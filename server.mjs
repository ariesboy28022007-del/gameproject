// HTTP + WebSocket server: serves the static game files and runs the authoritative arena.
//   POST /api/join  -> { id, token, code }       (create or enter a room)
//   WS   /ws        -> client sends {type:'hello', token}, then {type:'ready'|'leave'|'input'};
//                      server pushes {type:'layout'} once per match and {type:'state'} at 30 Hz.
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { networkInterfaces } from 'node:os';
import { Rooms, SESSION_EXPIRED } from './src/net/rooms.js';
import { acceptWebSocket } from './src/net/ws.js';

const MAX_BODY_BYTES = 4096;
const JOIN_LIMIT = { windowMs: 60_000, max: 25 };
const MAX_WS_PER_IP = 30;
const MAX_MESSAGES_PER_SECOND = 150; // the client sends one input per 60 Hz tick
const HELLO_TIMEOUT_MS = 5000;
const TICK_MS = 1000 / 60;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css',
  '.js': 'text/javascript',
  '.ttf': 'font/ttf',
};
// Only these files are ever served: the game itself, never tests or package files.
const PUBLIC_FILES = /^\/(index\.html|online\.html|style\.css|online\.css|touch\.css)$/;
const PUBLIC_MODULES = /^\/src\/[\w/-]+\.js$/;
const PUBLIC_FONTS = /^\/fonts\/[\w-]+\.ttf$/;
// No third-party code or requests; inline styles are used by a few elements.
const CSP =
  "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; " +
  "connect-src 'self' ws: wss:; font-src 'self'; frame-ancestors 'none'; base-uri 'none'";

/** Error whose message is safe to show to the player. */
class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

/**
 * Maps a URL path to a file inside `root`, or returns null if it is not public.
 * `pathApi` is injectable so the check can be tested for Windows-style paths.
 */
export function resolvePublicFile(root, pathname, pathApi = path) {
  if (pathname === '/') pathname = '/index.html';
  if (
    !PUBLIC_FILES.test(pathname) &&
    !PUBLIC_MODULES.test(pathname) &&
    !PUBLIC_FONTS.test(pathname)
  )
    return null;
  const file = pathApi.resolve(root, '.' + pathname);
  const relative = pathApi.relative(root, file);
  const escapes = relative === '' || relative.startsWith('..') || pathApi.isAbsolute(relative);
  return escapes ? null : file;
}

const isObject = value => typeof value === 'object' && value !== null && !Array.isArray(value);

async function readJson(req) {
  let raw = '';
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > MAX_BODY_BYTES) throw new HttpError(413, 'Запрос слишком большой');
  }
  let data;
  try {
    data = JSON.parse(raw || '{}');
  } catch {
    throw new HttpError(400, 'Некорректный запрос');
  }
  if (!isObject(data)) throw new HttpError(400, 'Некорректный запрос');
  return data;
}

/**
 * `trustProxy`: behind Render, Fly or nginx every request comes from the proxy, so the real
 * client address is read from X-Forwarded-For. Leave it off when players connect directly.
 */
export function createServer({ trustProxy = process.env.TRUST_PROXY === '1' } = {}) {
  const root = path.resolve(import.meta.dirname);
  const rooms = new Rooms();
  const clients = new Map(); // token -> { conn, layoutFor }
  const socketsPerIp = new Map();
  const joinLimits = new Map(); // ip -> { time, count }
  const layoutJson = new WeakMap(); // Arena -> serialized layout

  const clientIp = req =>
    (trustProxy &&
      String(req.headers['x-forwarded-for'] || '')
        .split(',')[0]
        .trim()) ||
    req.socket.remoteAddress;
  const sameOrigin = req => {
    const origin = req.headers.origin;
    return (
      !origin || origin === `http://${req.headers.host}` || origin === `https://${req.headers.host}`
    );
  };
  const send = (res, status, value) => {
    res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(value));
  };

  function checkJoinRate(ip) {
    const now = Date.now();
    const entry = joinLimits.get(ip) || { time: now, count: 0 };
    if (now - entry.time > JOIN_LIMIT.windowMs) {
      entry.time = now;
      entry.count = 0;
    }
    joinLimits.set(ip, entry);
    if (++entry.count > JOIN_LIMIT.max)
      throw new HttpError(429, 'Слишком много подключений. Подожди минуту.');
  }

  async function handleApi(req, res, url) {
    if (!sameOrigin(req)) throw new HttpError(403, 'Недопустимый источник запроса');
    if (url.pathname !== '/api/join') throw new HttpError(404, 'Не найдено');
    if (req.method !== 'POST') throw new HttpError(405, 'Метод не поддерживается');
    const data = await readJson(req);
    checkJoinRate(clientIp(req));
    return send(res, 200, rooms.join(data));
  }

  async function serveStatic(req, res, url) {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405);
      return res.end();
    }
    if (url.pathname === '/healthz') {
      res.writeHead(200, { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store' });
      return res.end('ok');
    }
    let pathname;
    try {
      pathname = decodeURIComponent(url.pathname);
    } catch {
      res.writeHead(400);
      return res.end();
    }
    const file = resolvePublicFile(root, pathname);
    if (!file) {
      res.writeHead(404);
      return res.end('Not found');
    }
    const content = await readFile(file);
    const type = MIME[path.extname(file)];
    res.writeHead(200, {
      'Content-Type': type,
      'Cache-Control': 'no-cache',
      'X-Content-Type-Options': 'nosniff',
      ...(type.startsWith('text/html') ? { 'Content-Security-Policy': CSP } : {}),
    });
    res.end(req.method === 'HEAD' ? undefined : content);
  }

  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://localhost');
      if (url.pathname.startsWith('/api/')) await handleApi(req, res, url);
      else await serveStatic(req, res, url);
    } catch (error) {
      if (res.headersSent) return res.end();
      // Game rule errors from Rooms carry player-facing text; anything else stays internal.
      const status = error instanceof HttpError ? error.status : error.playerFacing ? 400 : 500;
      const message =
        error instanceof HttpError || error.playerFacing ? error.message : 'Ошибка сервера';
      if (status === 500) console.error(error);
      send(res, status, { error: message });
    }
  });

  // ---- WebSocket ---------------------------------------------------------------------------
  function sendState(token, room, cache) {
    const client = clients.get(token);
    if (!client) return;
    const game = room.game;
    if (game && client.layoutFor !== game) {
      let layout = layoutJson.get(game);
      if (!layout)
        layoutJson.set(
          game,
          (layout = JSON.stringify({
            type: 'layout',
            theme: game.theme,
            platforms: game.layout(),
          })),
        );
      client.conn.send(layout);
      client.layoutFor = game;
    }
    let json = cache?.get(room);
    if (!json) {
      json = JSON.stringify({ type: 'state', ...rooms.snapshot(room) });
      cache?.set(room, json);
    }
    client.conn.send(json);
  }

  /** Tells the player what went wrong; an expired session also ends the connection. */
  function sendError(conn, message, code) {
    conn.send(JSON.stringify({ type: 'error', code, message }));
    if (code === 'expired') conn.close(4001, 'expired');
  }

  server.on('upgrade', (req, socket, head) => {
    const url = new URL(req.url, 'http://localhost');
    const ip = clientIp(req);
    if (url.pathname !== '/ws' || !sameOrigin(req)) {
      socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
      return;
    }
    if ((socketsPerIp.get(ip) || 0) >= MAX_WS_PER_IP) {
      socket.end('HTTP/1.1 429 Too Many Requests\r\nConnection: close\r\n\r\n');
      return;
    }
    const conn = acceptWebSocket(req, socket, head, { maxPayload: MAX_BODY_BYTES });
    if (!conn) return;
    socketsPerIp.set(ip, (socketsPerIp.get(ip) || 0) + 1);
    let token = null;
    let windowStart = Date.now();
    let count = 0;
    const helloTimer = setTimeout(() => {
      if (!token) conn.close(1008, 'hello expected');
    }, HELLO_TIMEOUT_MS);

    conn.onmessage = text => {
      const now = Date.now();
      if (now - windowStart > 1000) {
        windowStart = now;
        count = 0;
      }
      if (++count > MAX_MESSAGES_PER_SECOND) return conn.close(1008, 'too many messages');
      let message;
      try {
        message = JSON.parse(text);
      } catch {
        return conn.close(1003, 'bad json');
      }
      if (!isObject(message)) return conn.close(1003, 'bad message');
      try {
        if (!token) {
          if (message.type !== 'hello') return conn.close(1008, 'hello expected');
          const session = rooms.get(message.token);
          token = message.token;
          clearTimeout(helloTimer);
          clients.get(token)?.conn.close(4000, 'replaced'); // one live connection per player
          clients.set(token, { conn, layoutFor: null });
          sendState(token, session.room);
          return;
        }
        rooms.action(token, message);
        if (message.type === 'leave') conn.close(1000, 'left');
      } catch (error) {
        if (error.code === 'expired') sendError(conn, error.message, 'expired');
        else sendError(conn, error.playerFacing ? error.message : 'Некорректный запрос');
      }
    };
    conn.onclose = () => {
      clearTimeout(helloTimer);
      const left = (socketsPerIp.get(ip) || 1) - 1;
      if (left > 0) socketsPerIp.set(ip, left);
      else socketsPerIp.delete(ip);
      if (token && clients.get(token)?.conn === conn) clients.delete(token);
    };
  });

  function broadcastStates() {
    const cache = new Map(); // one JSON string per room, shared by every player in it
    for (const [token, client] of clients) {
      const session = rooms.sessions.get(token);
      if (session) sendState(token, session.room, cache);
      else {
        sendError(client.conn, SESSION_EXPIRED, 'expired');
        clients.delete(token);
      }
    }
  }

  // Fixed 60 Hz simulation; states are pushed to every client at 30 Hz.
  let previous = performance.now();
  let accumulator = 0;
  let frames = 0;
  const clock = setInterval(() => {
    const now = performance.now();
    accumulator += Math.min(0.25, (now - previous) / 1000);
    previous = now;
    while (accumulator >= 1 / 60) {
      rooms.tick();
      accumulator -= 1 / 60;
    }
    if (++frames % 2 === 0) broadcastStates();
    if (frames % 3600 === 0)
      for (const [ip, entry] of joinLimits)
        if (Date.now() - entry.time > JOIN_LIMIT.windowMs) joinLimits.delete(ip);
  }, TICK_MS);

  server.on('close', () => {
    clearInterval(clock);
    for (const { conn } of clients.values()) conn.close(1001, 'server stopping');
  });
  return { server, rooms };
}

const isMain =
  process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isMain) {
  const port = Number(process.env.PORT || 5173);
  createServer().server.listen(port, '0.0.0.0', () => {
    console.log(`King of the Hill: http://localhost:${port}`);
    for (const list of Object.values(networkInterfaces()))
      for (const net of list || [])
        if (net.family === 'IPv4' && !net.internal)
          console.log(`Игрокам в одной сети: http://${net.address}:${port}`);
  });
}
