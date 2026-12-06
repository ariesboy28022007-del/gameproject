// Client-side prediction for the local player. Without it every key press would wait a full
// network round trip (up to ~0.4 s on a distant server) before anything moved on screen.
//
// The client simulates its own movement with the same `stepMovement` as the server, one tick per
// input, and numbers every input. Each server snapshot says which input it has already used
// (`ack`); the client restarts from that authoritative state and replays the newer inputs. If the
// result differs from what was shown (a hit, a collapsing block), the picture glides to the
// corrected spot instead of jumping.
import { stepMovement, STEP } from './arena.js';

const MOVEMENT_FIELDS = [
  'x',
  'y',
  'vx',
  'vy',
  'w',
  'h',
  'ground',
  'coyote',
  'buffer',
  'face',
  'onIce',
];
const MAX_HISTORY = 240; // 4 seconds of inputs
const SNAP_DISTANCE = 160; // larger corrections teleport instead of gliding
const GLIDE_RATE = 14; // 1/s: how quickly a correction fades out

export class Predictor {
  constructor() {
    this.reset();
  }
  reset() {
    this.seq = 0;
    this.history = []; // inputs the server has not confirmed yet
    this.prev = {};
    this.state = null; // predicted body, same shape as a server player
    this.offset = { x: 0, y: 0 }; // pending visual correction
  }
  /**
   * Simulates one 60 Hz tick of local input and returns the message to send (with its number).
   * `platforms` is the current island list (with `gone` flags).
   */
  tick(input, platforms) {
    const entry = { seq: ++this.seq, ...input };
    this.history.push(entry);
    if (this.history.length > MAX_HISTORY) this.history.shift();
    if (this.state) stepMovement(this.state, entry, this.prev, platforms, STEP);
    this.prev = entry;
    return entry;
  }
  /** Re-bases the prediction on the server's view of this player. */
  reconcile(server, platforms) {
    if (!server?.alive) return this.reset();
    const old = this.state;
    const state = { immune: server.immune };
    for (const f of MOVEMENT_FIELDS) state[f] = server[f];
    let prev = this.history.find(e => e.seq === server.ack) || {};
    this.history = this.history.filter(e => e.seq > server.ack);
    for (const e of this.history) {
      stepMovement(state, e, prev, platforms, STEP);
      prev = e;
    }
    if (old) {
      const dx = old.x + this.offset.x - state.x,
        dy = old.y + this.offset.y - state.y;
      if (Math.hypot(dx, dy) > SNAP_DISTANCE) this.offset = { x: 0, y: 0 };
      else this.offset = { x: dx, y: dy };
    }
    this.state = state;
  }
  /** Lets a pending correction fade away; call once per frame. */
  glide(dt) {
    const k = Math.exp(-GLIDE_RATE * dt);
    this.offset.x *= k;
    this.offset.y *= k;
  }
  /** Where to draw the local player, or null before the first snapshot. */
  position() {
    return this.state && { x: this.state.x + this.offset.x, y: this.state.y + this.offset.y };
  }
}
