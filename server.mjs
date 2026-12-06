// HTTP + SSE server: serves the static game files and the authoritative LAN arena API.
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { networkInterfaces } from 'node:os';
import { Rooms } from './src/net/rooms.js';

const MAX_BODY_BYTES = 4096;
const JOIN_LIMIT = { windowMs: 60_000, max: 25 };
const MAX_SSE_BACKLOG = 256_000;
const TICK_MS = 1000 / 60;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css',
  '.js': 'text/javascript',
  '.ttf': 'font/ttf',
};
// Only these files are ever served: the game itself, never tests or package files.
const PUBLIC_FILES = /^\/(index\.html|online\.html|style\.css|online\.css)$/;
const PUBLIC_MODULES = /^\/src\/[\w/-]+\.js$/;
const PUBLIC_FONTS = /^\/fonts\/[\w-]+\.ttf$/;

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
  if (typeof data !== 'object' || data === null || Array.isArray(data))
    throw new HttpError(400, 'Некорректный запрос');
  return data;
}

export function createServer() {
  const root = path.resolve(import.meta.dirname);
  const rooms = new Rooms();
  const streams = new Map(); // token -> open SSE response
  const joinLimits = new Map(); // ip -> { time, count }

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

  function openEventStream(req, res, url) {
    const token = url.searchParams.get('token');
    const { room } = rooms.get(token);
    streams.get(token)?.end();
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    res.write(`data: ${JSON.stringify(rooms.snapshot(room))}\n\n`);
    streams.set(token, res);
    req.on('close', () => {
      if (streams.get(token) === res) streams.delete(token);
    });
  }

  async function handleApi(req, res, url) {
    const origin = req.headers.origin;
    if (
      origin &&
      origin !== `http://${req.headers.host}` &&
      origin !== `https://${req.headers.host}`
    )
      throw new HttpError(403, 'Недопустимый источник запроса');
    if (url.pathname === '/api/events' && req.method === 'GET')
      return openEventStream(req, res, url);
    if (req.method !== 'POST') throw new HttpError(405, 'Метод не поддерживается');
    const data = await readJson(req);
    if (url.pathname === '/api/join') {
      checkJoinRate(req.socket.remoteAddress);
      return send(res, 200, rooms.join(data));
    }
    if (url.pathname === '/api/action') {
      rooms.action(req.headers.authorization?.replace(/^Bearer /, ''), data);
      return send(res, 200, { ok: true });
    }
    throw new HttpError(404, 'Не найдено');
  }

  async function serveStatic(req, res, url) {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405);
      return res.end();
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
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(file)],
      'Cache-Control': 'no-cache',
      'X-Content-Type-Options': 'nosniff',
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

  // Fixed 60 Hz simulation; snapshots are pushed to every SSE client at 20 Hz.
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
    if (++frames % 3 === 0) broadcastSnapshots();
    if (frames % 3600 === 0)
      for (const [ip, entry] of joinLimits)
        if (Date.now() - entry.time > JOIN_LIMIT.windowMs) joinLimits.delete(ip);
  }, TICK_MS);

  function broadcastSnapshots() {
    for (const [token, res] of streams) {
      const session = rooms.sessions.get(token);
      if (!session) {
        res.end();
        streams.delete(token);
      } else if (res.writableLength > MAX_SSE_BACKLOG) {
        res.destroy(); // slow client: drop it instead of buffering without limit
        streams.delete(token);
      } else {
        res.write(`data: ${JSON.stringify(rooms.snapshot(session.room))}\n\n`);
      }
    }
  }

  server.on('close', () => {
    clearInterval(clock);
    for (const res of streams.values()) res.end();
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
