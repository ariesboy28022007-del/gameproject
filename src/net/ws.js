// Minimal dependency-free WebSocket server side (RFC 6455): text messages only.
// Enough for this game: handshake, masked client frames, ping/pong, close, size and backlog limits.
import { createHash } from 'node:crypto';

const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const OP = { CONT: 0x0, TEXT: 0x1, BINARY: 0x2, CLOSE: 0x8, PING: 0x9, PONG: 0xa };
const MAX_BACKLOG = 512_000; // bytes queued for a slow client before it is dropped

export const acceptKey = key =>
  createHash('sha1')
    .update(key + GUID)
    .digest('base64');

/** Builds one unmasked server frame. */
export function encodeFrame(opcode, payload = Buffer.alloc(0)) {
  const body = Buffer.isBuffer(payload) ? payload : Buffer.from(payload);
  let header;
  if (body.length < 126) header = Buffer.from([0x80 | opcode, body.length]);
  else if (body.length < 65536) {
    header = Buffer.alloc(4);
    header[0] = 0x80 | opcode;
    header[1] = 126;
    header.writeUInt16BE(body.length, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x80 | opcode;
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(body.length), 2);
  }
  return Buffer.concat([header, body]);
}

/**
 * Takes over an HTTP upgrade request. Returns a connection object, or null (after answering the
 * request with an error) when the handshake is invalid.
 * Handlers: `conn.onmessage(text)`, `conn.onclose()`. Methods: `send(text)`, `close(code, reason)`.
 */
export function acceptWebSocket(req, socket, head, { maxPayload = 4096 } = {}) {
  const key = req.headers['sec-websocket-key'];
  const valid =
    req.method === 'GET' &&
    String(req.headers.upgrade).toLowerCase() === 'websocket' &&
    /upgrade/i.test(String(req.headers.connection)) &&
    req.headers['sec-websocket-version'] === '13' &&
    typeof key === 'string' &&
    Buffer.from(key, 'base64').length === 16;
  if (!valid) {
    socket.end('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n');
    return null;
  }
  socket.write(
    'HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n' +
      `Sec-WebSocket-Accept: ${acceptKey(key)}\r\n\r\n`,
  );
  socket.setNoDelay(true);

  const conn = { onmessage: null, onclose: null, closed: false, socket };
  let buffer = head?.length ? Buffer.from(head) : Buffer.alloc(0);
  let closeSent = false;

  const finish = () => {
    if (conn.closed) return;
    conn.closed = true;
    conn.onclose?.();
  };
  conn.send = text => {
    if (conn.closed || closeSent) return false;
    if (socket.writableLength > MAX_BACKLOG) {
      socket.destroy(); // too slow to keep up: drop instead of buffering without limit
      return false;
    }
    socket.write(encodeFrame(OP.TEXT, text));
    return true;
  };
  conn.ping = () => !conn.closed && !closeSent && socket.write(encodeFrame(OP.PING));
  conn.close = (code = 1000, reason = '') => {
    if (conn.closed || closeSent) return;
    closeSent = true;
    const body = Buffer.alloc(2 + Buffer.byteLength(reason));
    body.writeUInt16BE(code, 0);
    body.write(reason, 2);
    socket.end(encodeFrame(OP.CLOSE, body));
  };

  function parse() {
    while (buffer.length >= 2 && !closeSent) {
      const fin = (buffer[0] & 0x80) !== 0;
      const rsv = buffer[0] & 0x70;
      const opcode = buffer[0] & 0x0f;
      const masked = (buffer[1] & 0x80) !== 0;
      let length = buffer[1] & 0x7f;
      let offset = 2;
      if (length === 126) {
        if (buffer.length < 4) return;
        length = buffer.readUInt16BE(2);
        offset = 4;
      } else if (length === 127) {
        if (buffer.length < 10) return;
        const big = buffer.readBigUInt64BE(2);
        if (big > BigInt(maxPayload)) return conn.close(1009, 'too big');
        length = Number(big);
        offset = 10;
      }
      if (rsv || !masked) return conn.close(1002, 'protocol error'); // clients must mask
      if (length > maxPayload) return conn.close(1009, 'too big');
      if (buffer.length < offset + 4 + length) return;
      const mask = buffer.subarray(offset, offset + 4);
      const payload = Buffer.from(buffer.subarray(offset + 4, offset + 4 + length));
      for (let i = 0; i < payload.length; i++) payload[i] ^= mask[i & 3];
      buffer = buffer.subarray(offset + 4 + length);

      if (opcode === OP.PING) socket.write(encodeFrame(OP.PONG, payload));
      else if (opcode === OP.PONG) continue;
      else if (opcode === OP.CLOSE) return conn.close(1000);
      else if (opcode === OP.TEXT && fin) conn.onmessage?.(payload.toString('utf8'));
      else return conn.close(1003, 'text messages only'); // binary, fragmented, continuation
    }
  }

  socket.on('data', chunk => {
    buffer = buffer.length ? Buffer.concat([buffer, chunk]) : chunk;
    parse();
    // After parsing only one incomplete frame may remain; never hold more than that plus slack.
    if (buffer.length > maxPayload + 16) conn.close(1009, 'too big');
  });
  socket.on('close', finish);
  socket.on('error', () => socket.destroy());
  if (buffer.length) parse();
  return conn;
}
