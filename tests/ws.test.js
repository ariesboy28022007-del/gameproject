import test from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import { createServer } from '../server.mjs';
import { acceptKey, encodeFrame } from '../src/net/ws.js';

test('WebSocket accept key matches the RFC 6455 example', () => {
  assert.equal(acceptKey('dGhlIHNhbXBsZSBub25jZQ=='), 's3pPLMBiTxaQ9kYGzzhZRbK+xOo=');
});

test('server frames use the shortest length encoding', () => {
  assert.deepEqual([...encodeFrame(1, 'hi')], [0x81, 2, 104, 105]);
  const medium = encodeFrame(1, 'x'.repeat(300));
  assert.deepEqual([...medium.subarray(0, 4)], [0x81, 126, 1, 44]);
  const large = encodeFrame(1, 'x'.repeat(70000));
  assert.equal(large[1], 127);
  assert.equal(large.readBigUInt64BE(2), 70000n);
});

async function start() {
  const { server, rooms } = createServer({ trustProxy: false });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  const base = `http://127.0.0.1:${port}`;
  const join = async body =>
    (await fetch(base + '/api/join', { method: 'POST', body: JSON.stringify(body) })).json();
  const stop = async () => {
    server.closeAllConnections();
    await new Promise(r => server.close(r));
  };
  return { server, rooms, port, base, join, stop };
}

/** Browser-style client built on Node's global WebSocket, with a queue of parsed messages. */
function connect(port, token, { hello = true } = {}) {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
  const queue = [],
    waiters = [];
  const closed = new Promise(resolve => (ws.onclose = e => resolve(e.code)));
  ws.onmessage = e => {
    const message = JSON.parse(e.data);
    const index = waiters.findIndex(w => w.test(message));
    if (index >= 0) waiters.splice(index, 1)[0].resolve(message);
    else queue.push(message);
  };
  const opened = new Promise((resolve, reject) => {
    ws.onopen = () => {
      if (hello) ws.send(JSON.stringify({ type: 'hello', token }));
      resolve();
    };
    ws.onerror = reject;
  });
  const next = test =>
    new Promise((resolve, reject) => {
      const found = queue.findIndex(test);
      if (found >= 0) return resolve(queue.splice(found, 1)[0]);
      const timer = setTimeout(() => reject(new Error('timeout waiting for message')), 3000);
      waiters.push({ test, resolve: m => (clearTimeout(timer), resolve(m)) });
    });
  return { ws, opened, closed, next, send: m => ws.send(JSON.stringify(m)) };
}

test('two players: hello, ready, one layout per match, slim states, input and leave', async () => {
  const t = await start();
  try {
    const a = await t.join({ create: true, name: 'A' });
    const b = await t.join({ code: a.code, name: 'B' });
    const ca = connect(t.port, a.token),
      cb = connect(t.port, b.token);
    await Promise.all([ca.opened, cb.opened]);
    const first = await ca.next(m => m.type === 'state');
    assert.equal(first.game, null);
    assert.equal(first.members.length, 2);
    ca.send({ type: 'ready', ready: true });
    cb.send({ type: 'ready', ready: true });
    // Fast-forward through the countdown instead of waiting three real seconds.
    await new Promise(r => setTimeout(r, 100));
    for (let i = 0; i < 182; i++) t.rooms.tick();
    const layout = await ca.next(m => m.type === 'layout');
    assert.ok(layout.platforms.length > 90);
    const running = await ca.next(m => m.type === 'state' && m.game?.phase === 'running');
    assert.equal(running.game.platforms, undefined, 'platforms are not repeated in every state');
    assert.ok(running.game.platformState.every(p => typeof p.id === 'number'));
    assert.ok(JSON.stringify(running).length < 3000, 'state stays small');
    ca.send({ type: 'input', input: { right: true } });
    await new Promise(r => setTimeout(r, 100));
    t.rooms.tick();
    assert.ok(t.rooms.sessions.get(a.token).room.game.players[0].vx > 0);
    // Leaving closes the socket and removes the player.
    ca.send({ type: 'leave' });
    assert.equal(await ca.closed, 1000);
    assert.equal(t.rooms.sessions.has(a.token), false);
    cb.ws.close();
  } finally {
    await t.stop();
  }
});

test('bad hello token is told the session expired and disconnected', async () => {
  const t = await start();
  try {
    const c = connect(t.port, 'nope');
    await c.opened;
    const error = await c.next(m => m.type === 'error');
    assert.equal(error.code, 'expired');
    assert.equal(await c.closed, 4001);
  } finally {
    await t.stop();
  }
});

test('a second connection with the same token replaces the first', async () => {
  const t = await start();
  try {
    const a = await t.join({ create: true, name: 'A' });
    const first = connect(t.port, a.token);
    await first.opened;
    await first.next(m => m.type === 'state');
    const second = connect(t.port, a.token);
    await second.opened;
    assert.equal(await first.closed, 4000);
    await second.next(m => m.type === 'state');
    second.ws.close();
  } finally {
    await t.stop();
  }
});

/** Sends raw bytes to /ws and reports the close code the server answers with. */
function rawClient(port, origin, frames) {
  return new Promise(resolve => {
    const socket = net.connect(port, '127.0.0.1');
    let data = Buffer.alloc(0),
      upgraded = false;
    socket.on('connect', () =>
      socket.write(
        'GET /ws HTTP/1.1\r\nHost: 127.0.0.1\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n' +
          'Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nSec-WebSocket-Version: 13\r\n' +
          (origin ? `Origin: ${origin}\r\n` : '') +
          '\r\n',
      ),
    );
    socket.on('data', chunk => {
      data = Buffer.concat([data, chunk]);
      const end = data.indexOf('\r\n\r\n');
      if (!upgraded && end >= 0) {
        if (!data.toString().startsWith('HTTP/1.1 101'))
          return resolve(data.toString().split('\r\n')[0]);
        upgraded = true;
        data = data.subarray(end + 4);
        for (const frame of frames) socket.write(frame);
      }
      if (upgraded && data.length >= 4 && data[0] === 0x88) resolve(data.readUInt16BE(2));
    });
    socket.on('close', () => resolve('closed'));
  });
}
const maskedFrame = (opcode, payload, fin = true) => {
  const body = Buffer.from(payload),
    mask = Buffer.from([1, 2, 3, 4]);
  const header =
    body.length < 126 ? Buffer.from([(fin ? 0x80 : 0) | opcode, 0x80 | body.length]) : null;
  return Buffer.concat([header, mask, Buffer.from(body.map((b, i) => b ^ mask[i & 3]))]);
};

test('protocol abuse is rejected: bad origin, unmasked, binary, fragmented, oversized, bad JSON', async () => {
  const t = await start();
  try {
    assert.match(await rawClient(t.port, 'https://evil.example', []), /403/);
    const unmasked = encodeFrame(1, '{}');
    assert.equal(await rawClient(t.port, null, [unmasked]), 1002);
    assert.equal(await rawClient(t.port, null, [maskedFrame(2, 'bin')]), 1003);
    assert.equal(await rawClient(t.port, null, [maskedFrame(1, '{}', false)]), 1003);
    assert.equal(await rawClient(t.port, null, [maskedFrame(1, 'not json')]), 1003);
    assert.equal(await rawClient(t.port, null, [maskedFrame(1, '[]')]), 1003);
    assert.equal(await rawClient(t.port, null, [maskedFrame(1, '{"type":"input"}')]), 1008);
    const big = Buffer.concat([Buffer.from([0x81, 0xfe, 0x20, 0x00, 1, 2, 3, 4])]); // claims 8192 bytes
    assert.equal(await rawClient(t.port, null, [big]), 1009);
  } finally {
    await t.stop();
  }
});

test('static files, CSP, health check and cross-origin join rules', async () => {
  const t = await start();
  try {
    const html = await fetch(t.base + '/online.html');
    assert.equal(html.status, 200);
    assert.match(html.headers.get('content-security-policy'), /default-src 'self'/);
    assert.equal((await fetch(t.base + '/healthz')).status, 200);
    assert.equal((await fetch(t.base + '/package.json')).status, 404);
    assert.equal((await fetch(t.base + '/api/events?token=x')).status, 404, 'SSE endpoint is gone');
    const forbidden = await fetch(t.base + '/api/join', {
      method: 'POST',
      headers: { Origin: 'https://other.example' },
      body: '{}',
    });
    assert.equal(forbidden.status, 403);
  } finally {
    await t.stop();
  }
});

test('join rate limit uses X-Forwarded-For only when the proxy is trusted', async () => {
  for (const trusted of [false, true]) {
    const { server } = createServer({ trustProxy: trusted });
    await new Promise(r => server.listen(0, '127.0.0.1', r));
    const url = `http://127.0.0.1:${server.address().port}/api/join`;
    let limited = 0;
    for (let i = 0; i < 30; i++) {
      const r = await fetch(url, {
        method: 'POST',
        headers: { 'X-Forwarded-For': `10.0.0.${i}` },
        body: JSON.stringify({ create: true, name: 'x' }),
      });
      if (r.status === 429) limited++;
    }
    // Untrusted: every request counts against 127.0.0.1. Trusted: 30 different clients.
    assert.equal(limited > 0, !trusted);
    server.closeAllConnections();
    await new Promise(r => server.close(r));
  }
});
