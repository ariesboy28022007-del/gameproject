// Authoritative, dependency-free simulation; browser receives snapshots only.
import { overlap, clamp } from '../util.js';
import {
  PHYSICS,
  bodyHeight,
  walkSpeed,
  accelerate,
  applyGravity,
  updateJumpTimers,
  startJump,
} from '../physics.js';
// While recently hit, steering is weak so knockback can really push a player off a small island.
const HIT_STUN_CONTROL = 0.2;
const MAX_QUEUED_INPUTS = 6; // beyond this the oldest inputs are skipped instead of adding delay
// Map scale is tied to the jump in physics.js: a row must be reachable with a comfortable margin
// (ROW_STEP well under the jump height) while skipping a whole row stays impossible
// (2 * ROW_STEP above the jump height). tests/online.test.js enforces both.
export const ROW_STEP = 120; // vertical distance between island rows
export const COLUMN_STEP = 180; // sideways shift between neighbouring rows
const ROWS = 35;
export const WIDTH = 2400,
  TOP = 360,
  FLOOR = TOP + (ROWS + 1) * ROW_STEP,
  STEP = 1 / 60;
// The lava used to be tuned for 98 px rows; keep the same pace per row on the taller map.
const LAVA_SCALE = ROW_STEP / 98;
const EDGE_MARGIN = 70; // keeps the widest island fully inside the map
/**
 * Arena maps. Every map has the same island layout; `ice` makes most islands slippery and `lava`
 * scales how fast the lava rises. Looks live in the client (`client.js`).
 */
export const ARENA_THEMES = [
  { name: 'Изумрудные руины', ice: false, lava: 1 },
  { name: 'Ледяной предел', ice: true, lava: 1 },
  { name: 'Пепельная цитадель', ice: false, lava: 1.25 },
];
export const themeIndex = value => (Number.isInteger(value) && ARENA_THEMES[value] ? value : 0);
export function createPlatforms(theme = 0) {
  const icy = ARENA_THEMES[themeIndex(theme)].ice;
  const out = [{ id: 0, x: 0, y: FLOOR, w: WIDTH, h: 80 }];
  const add = (cx, y, w, extra = {}) => {
    const found = out.find(p => p.x + p.w / 2 === cx && p.y === y);
    if (found) return found;
    const p = { id: out.length, x: cx - w / 2, y, w, h: 22, ...extra };
    out.push(p);
    return p;
  };
  // Six approaches funnel into a single stepping stone, then fork again.
  // Grid spacing leaves actual air beside every solid underside.
  let routes = [220, 640, 1060, 1480, 1900, 2180];
  for (let row = 1; row <= ROWS; row++) {
    if (row === 13) routes = [1060, 1060];
    if (row === 23) routes = [1060, 1060];
    routes = routes.map((x, i) => {
      if (row <= 3) return x + (row % 2 ? -COLUMN_STEP : COLUMN_STEP);
      if (row <= 12) {
        const target = row % 2 ? 1060 - COLUMN_STEP : 1060;
        return x + Math.sign(target - x) * Math.min(COLUMN_STEP, Math.abs(target - x));
      }
      if (row <= 17) return x + (i === 0 ? -COLUMN_STEP : COLUMN_STEP);
      if (row <= 22) {
        const target = row % 2 ? 1060 - COLUMN_STEP : 1060;
        return x + Math.sign(target - x) * Math.min(COLUMN_STEP, Math.abs(target - x));
      }
      if (row <= 27) return x + (i === 0 ? -COLUMN_STEP : COLUMN_STEP);
      if (row <= 32) {
        const target = row % 2 ? 1060 - COLUMN_STEP : 1060;
        return x + Math.sign(target - x) * Math.min(COLUMN_STEP, Math.abs(target - x));
      }
      return x + (row % 2 ? COLUMN_STEP : -COLUMN_STEP);
    });
    routes = routes.map(x => clamp(x, EDGE_MARGIN, WIDTH - EDGE_MARGIN));
    for (const x of new Set(routes)) {
      const offset =
        row === 12 || row === 22 || row >= 33 ? 0 : ((Math.round(x / COLUMN_STEP) % 3) - 1) * 9;
      add(x, FLOOR - row * ROW_STEP + offset, [88, 104, 120][row % 3], {
        row,
        choke: row === 12 || row === 22,
        // Two rows in three are icy; choke points and the last approach stay solid so the
        // final climb to the crown is not a lottery.
        ice: icy && row % 3 !== 0 && row !== 12 && row !== 22 && row < 33,
      });
    }
  }
  // Broken crown: permanent gaps remain even before the final collapse.
  for (const x of [700, 880, 1060, 1240, 1420])
    add(x, TOP, 100, { top: true, crack: 0, gone: false });
  return out;
}
// Axis sweeps stop at the nearest solid face, including ceilings and sides.
export function movePlayer(p, platforms, dt) {
  const solid = platforms.filter(b => !b.gone),
    oldX = p.x,
    oldY = p.y;
  let x = clamp(oldX + p.vx * dt, 0, WIDTH - p.w);
  for (const b of solid)
    if (p.y + p.h > b.y && p.y < b.y + b.h) {
      if (p.vx > 0 && oldX + p.w <= b.x && x + p.w >= b.x) x = Math.min(x, b.x - p.w);
      if (p.vx < 0 && oldX >= b.x + b.w && x <= b.x + b.w) x = Math.max(x, b.x + b.w);
    }
  if (x !== oldX + p.vx * dt) p.vx = 0;
  p.x = x;
  let y = oldY + p.vy * dt;
  p.ground = false;
  for (const b of solid)
    if (p.x + p.w > b.x && p.x < b.x + b.w) {
      if (p.vy >= 0 && oldY + p.h <= b.y + 0.001 && y + p.h >= b.y) y = Math.min(y, b.y - p.h);
      if (p.vy < 0 && oldY >= b.y + b.h - 0.001 && y <= b.y + b.h) y = Math.max(y, b.y + b.h);
    }
  if (y !== oldY + p.vy * dt) {
    p.ground = p.vy >= 0;
    p.vy = 0;
  }
  p.y = y;
}
/**
 * One tick of a player's own movement: crouch, steering, jump, gravity and collisions.
 * The server runs it for everyone; the browser runs it for the local player (prediction), so the
 * two stay identical. `k` is this tick's input, `prev` the previous tick's.
 */
export function stepMovement(p, k, prev, platforms, dt) {
  p.immune = Math.max(0, p.immune - dt);
  const oldBottom = p.y + p.h,
    wanted = bodyHeight(k.crouch);
  if (
    wanted <= p.h ||
    !platforms.some(b => !b.gone && overlap({ ...p, y: oldBottom - wanted, h: wanted }, b))
  ) {
    p.h = wanted;
    p.y = oldBottom - p.h;
  }
  const dir = Number(!!k.right) - Number(!!k.left);
  if (dir) p.face = dir;
  p.vx = accelerate(
    p.vx,
    dir,
    walkSpeed(k.crouch),
    (p.ground ? (p.onIce ? PHYSICS.iceAccel : PHYSICS.groundAccel) : PHYSICS.airAccel) *
      (p.immune > 0 ? HIT_STUN_CONTROL : 1),
    dt,
  );
  updateJumpTimers(p, k.jump && !prev.jump, dt);
  const jumped = startJump(p);
  p.vy = applyGravity(p.vy, dt);
  movePlayer(p, platforms, dt);
  const floor =
    p.ground &&
    platforms.find(
      b => !b.gone && Math.abs(p.y + p.h - b.y) < 0.5 && p.x + p.w > b.x && p.x < b.x + b.w,
    );
  p.onIce = !!floor?.ice;
  return jumped;
}
export class Arena {
  constructor(members, random = Math.random, theme = 0) {
    this.random = random;
    this.theme = themeIndex(theme);
    this.time = 0;
    this.phase = 'running';
    this.winner = null;
    this.lava = FLOOR + 180;
    this.collapse = 0;
    this.nextChest = 3;
    this.chestWave = 0;
    this.serial = 0;
    this.events = [];
    this.eventSerial = 0;
    this.platforms = createPlatforms(this.theme);
    this.chests = [];
    this.arrows = [];
    this.players = members.map((m, i) => ({
      id: m.id,
      name: m.name,
      color: i,
      x: 100 + (i * (WIDTH - 230)) / Math.max(1, members.length - 1),
      y: FLOOR - PHYSICS.height,
      w: PHYSICS.width,
      h: PHYSICS.height,
      coyote: 0,
      buffer: 0,
      vx: 0,
      vy: 0,
      hp: 100,
      alive: true,
      ground: true,
      onIce: false,
      face: 1,
      weapon: 1,
      sword: false,
      bow: false,
      ammo: 0,
      cooldown: 0,
      immune: 0,
      charge: 0,
      input: {},
      queue: [], // inputs received but not yet simulated, one is used per tick
      ack: 0, // sequence number of the input used in the latest tick (the client replays newer ones)
      previous: {},
      lastInput: 0,
    }));
  }
  emit(type, p) {
    this.events.push({ id: ++this.eventSerial, type, by: p.id, x: p.x, y: p.y, time: this.time });
    this.events = this.events.slice(-96);
  }
  addChest(p, loot) {
    this.emit('spawn', p);
    this.chests.push({
      id: ++this.serial,
      x: p.x + p.w / 2 - 16,
      y: p.y - 28,
      w: 32,
      h: 28,
      platform: p.id,
      born: this.time,
      expires: this.time + 22,
      loot: loot || ['sword', 'bow', 'heal'][Math.floor(this.random() * 3)],
    });
  }
  spawnChests() {
    const alive = this.players.filter(p => p.alive),
      first = this.chestWave++ === 0;
    // Loot follows surviving players, not the lava far below them.
    const candidates = this.platforms.filter(
      p =>
        p.id !== 0 &&
        !p.gone &&
        !p.crack &&
        p.y < this.lava - 45 &&
        !this.chests.some(c => c.platform === p.id) &&
        (first
          ? p.row === 2
          : alive.some(a => p.y >= a.y - 3.5 * ROW_STEP && p.y <= a.y + a.h + 100)),
    );
    const count = Math.min(
      candidates.length,
      12 - this.chests.length,
      Math.max(2, Math.ceil(alive.length * (first ? 0.6 : 0.35))),
    );
    for (let i = 0; i < count; i++) {
      const p = candidates.splice(Math.floor(this.random() * candidates.length), 1)[0];
      this.addChest(p, first ? (this.random() < 0.5 ? 'sword' : 'bow') : undefined);
    }
    this.nextChest = this.time + 5 + this.random() * 3;
  }
  input(id, data) {
    const p = this.players.find(p => p.id === id);
    if (!p || !p.alive) return;
    const num = v => typeof v === 'number' && Number.isFinite(v);
    const entry = {
      seq: Number.isInteger(data.seq) ? clamp(data.seq, 0, 2 ** 31) : 0,
      left: data.left === true,
      right: data.right === true,
      jump: data.jump === true,
      crouch: data.crouch === true,
      use: data.use === true,
      attack: data.attack === true,
      slot: [1, 2, 3].includes(data.slot) ? data.slot : 0,
      aim: num(data.aim) ? clamp(data.aim, -Math.PI, Math.PI) : null,
    };
    p.queue.push(entry);
    if (p.queue.length > MAX_QUEUED_INPUTS) p.queue.splice(0, p.queue.length - MAX_QUEUED_INPUTS);
    p.lastInput = this.time;
  }
  disconnect(id) {
    const p = this.players.find(p => p.id === id);
    if (p) {
      p.hp = 0;
      p.alive = false;
    }
  }
  hit(p, damage, vx, vy) {
    if (!p.alive || p.immune > 0) return;
    this.emit('hit', p);
    p.hp -= damage;
    p.vx += vx;
    p.vy = Math.min(p.vy, vy);
    p.ground = false;
    p.immune = 0.38;
  }
  step(dt = STEP) {
    if (this.phase !== 'running') return;
    this.time += dt;
    this.events = this.events.filter(e => this.time - e.time < 2);
    // 12 seconds to find footing, then an accelerating ascent of about three minutes.
    if (this.time > 12)
      this.lava = Math.max(
        TOP + 65,
        this.lava -
          (13 + Math.min(15, (this.time - 12) * 0.08)) *
            LAVA_SCALE *
            ARENA_THEMES[this.theme].lava *
            dt,
      );
    if (this.lava <= TOP + 65) {
      this.collapse -= dt;
      if (this.collapse <= 0) {
        const available = this.platforms.filter(p => p.top && !p.gone && !p.crack);
        if (available.length) available[Math.floor(this.random() * available.length)].crack = 1.15;
        this.collapse = 1.5;
      }
    }
    for (const b of this.platforms)
      if (b.crack > 0) {
        b.crack -= dt;
        if (b.crack <= 0) {
          b.gone = true;
          b.drop = 0;
          b.dropV = 0;
        }
      }
    for (const b of this.platforms)
      if (b.gone && b.drop < 200) {
        b.dropV += 1000 * dt;
        b.drop += b.dropV * dt;
      }
    this.chests = this.chests.filter(
      c => c.y + c.h < this.lava && !this.platforms[c.platform].gone && c.expires > this.time,
    );
    if (this.time >= this.nextChest) this.spawnChests();
    const attacks = [];
    for (const p of this.players) {
      if (!p.alive) continue;
      if (p.queue.length) p.input = p.queue.shift(); // an empty queue repeats the last input
      p.ack = p.input.seq ?? 0;
      const k = this.time - p.lastInput > 1 ? {} : p.input,
        prev = p.previous;
      p.cooldown = Math.max(0, p.cooldown - dt);
      if (k.slot && (k.slot === 1 || (k.slot === 2 && p.sword) || (k.slot === 3 && p.bow))) {
        if (p.weapon !== k.slot) p.charge = 0;
        p.weapon = k.slot;
      }
      if (stepMovement(p, k, prev, this.platforms, dt)) this.emit('jump', p);
      if (k.use && !prev.use) {
        const c = this.chests.find(
          c => Math.abs(c.x + 16 - p.x - 14) < 70 && Math.abs(c.y - p.y) < 65,
        );
        if (c) {
          this.emit('chest', p);
          if (c.loot === 'sword') p.sword = true;
          if (c.loot === 'bow') {
            p.bow = true;
            p.ammo += 8;
          }
          if (c.loot === 'heal') p.hp = Math.min(100, p.hp + 35);
          this.chests.splice(this.chests.indexOf(c), 1);
        }
      }
      if (p.weapon === 3) {
        if (k.attack && p.ammo > 0) p.charge = Math.min(1.2, p.charge + dt);
        if (!k.attack && prev.attack && p.charge > 0 && p.cooldown === 0 && p.ammo > 0) {
          const power = p.charge / 1.2,
            angle = k.aim ?? (p.face === 1 ? 0 : Math.PI);
          this.arrows.push({
            id: ++this.serial,
            owner: p.id,
            x: p.x + 14,
            y: p.y + p.h * 0.4,
            vx: Math.cos(angle) * (450 + 550 * power),
            vy: Math.sin(angle) * (450 + 550 * power),
            life: 3,
            damage: 12 + 14 * power,
          });
          this.emit('bow', p);
          p.ammo--;
          p.cooldown = 0.35;
          p.charge = 0;
        }
        if (!k.attack) p.charge = 0;
      } else {
        p.charge = 0;
        if (k.attack && !prev.attack && p.cooldown === 0) {
          this.emit('attack', p);
          p.cooldown = p.weapon === 2 ? 0.48 : 0.38;
          attacks.push({
            owner: p.id,
            x: p.face === 1 ? p.x + p.w : p.x - (p.weapon === 2 ? 68 : 44),
            y: p.y,
            w: p.weapon === 2 ? 68 : 44,
            h: p.h,
            damage: p.weapon === 2 ? 24 : 10,
            force: p.face * (p.weapon === 2 ? 470 : 340),
          });
        }
      }
      p.previous = { ...k };
    }
    // Resolve all attacks before deciding who survived this tick.
    for (const a of attacks)
      for (const p of this.players)
        if (p.id !== a.owner && overlap(a, p)) this.hit(p, a.damage, a.force, -270);
    for (const a of this.arrows) {
      const oldX = a.x,
        oldY = a.y;
      a.vy += 310 * dt;
      a.x += a.vx * dt;
      a.y += a.vy * dt;
      a.life -= dt;
      const swept = {
        x: Math.min(oldX, a.x) - 4,
        y: Math.min(oldY, a.y) - 4,
        w: Math.abs(a.x - oldX) + 8,
        h: Math.abs(a.y - oldY) + 8,
      };
      for (const p of this.players)
        if (p.alive && p.id !== a.owner && overlap(swept, p)) {
          this.hit(p, a.damage, Math.sign(a.vx) * 360, -180);
          a.life = 0;
          break;
        }
      if (this.platforms.some(b => !b.gone && overlap(swept, b))) a.life = 0;
    }
    this.arrows = this.arrows.filter(a => a.life > 0);
    for (const p of this.players)
      if (p.alive && (p.hp <= 0 || p.y + p.h >= this.lava || p.y > FLOOR + 300)) {
        this.emit('death', p);
        p.alive = false;
        p.hp = 0;
        p.charge = 0;
        const ground = this.platforms.find(
          b =>
            !b.gone &&
            Math.abs(b.y - p.y - p.h) < 5 &&
            p.x + p.w > b.x &&
            p.x < b.x + b.w &&
            b.y < this.lava,
        );
        if (ground) {
          if (p.sword) this.addChest(ground, 'sword');
          if (p.bow) this.addChest(ground, 'bow');
        }
      }
    const alive = this.players.filter(p => p.alive);
    if (alive.length <= 1) {
      this.phase = 'finished';
      this.winner = alive[0]?.id ?? null;
      if (alive[0]) this.emit('win', alive[0]);
    }
  }
  /** Static island layout; sent once per match instead of inside every snapshot. */
  layout() {
    return this.platforms.map(({ id, x, y, w, h, top, ice }) => ({
      id,
      x,
      y,
      w,
      h,
      top: !!top,
      ice: !!ice,
    }));
  }
  snapshot() {
    return {
      events: this.events,
      time: this.time,
      phase: this.phase,
      winner: this.winner,
      lava: this.lava,
      // Only the summit blocks ever change (cracking and falling), so only they are sent.
      platformState: this.platforms
        .filter(b => b.top)
        .map(({ id, crack, gone, drop }) => ({ id, crack, gone, drop: Math.round(drop || 0) })),
      chests: this.chests,
      arrows: this.arrows,
      players: this.players.map(({ input, queue, previous, lastInput, ...p }) => p),
    };
  }
}
