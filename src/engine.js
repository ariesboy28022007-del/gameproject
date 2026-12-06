// Solo game simulation: physics, combat, hazards and win/lose rules. No DOM access.
import { throwVine, vineMovement } from './vines.js';
import { overlap } from './util.js';
import {
  PHYSICS,
  bodyHeight,
  walkSpeed,
  accelerate,
  applyGravity,
  updateJumpTimers,
  startJump,
} from './physics.js';
import { WORLD, THEMES, createLevel, actor } from './levels.js';
export { WORLD, THEMES, createLevel, actor, overlap };

export class Game {
  constructor(theme = 0, onEvent = () => {}) {
    this.theme = theme;
    this.onEvent = onEvent;
    this.reset();
  }
  reset() {
    this.level = createLevel(this.theme);
    this.player = actor();
    this.time = 0;
    this.deaths = 0;
    this.kills = 0;
    this.won = false;
    this.lost = false;
    this.previousAttack = false;
    this.projectiles = [];
    this.effects = [];
    this.previousJump = false;
    this.previousUse = false;
    this.maxHeight = 0;
  }
  selectWeapon(slot) {
    const p = this.player;
    const weapon = ['fist', 'sword', 'bow', 'pickaxe', 'vine'][slot - 1];
    if (weapon && (weapon === 'fist' || p[weapon])) p.weapon = weapon;
  }
  event(type, text) {
    this.onEvent(type, text);
  }
  respawn() {
    if (this.lost) return;
    const arena = this.level.arena;
    if (arena && ['crumbling', 'active'].includes(arena.state)) {
      arena.lives--;
      if (arena.lives <= 0) {
        this.deaths++;
        this.player.hp = 0;
        this.lost = true;
        this.event('lose', 'Три жизни закончились. Начни новый забег.');
        return;
      }
      const inventory = {
        sword: this.player.sword,
        bow: this.player.bow,
        pickaxe: this.player.pickaxe,
        weapon: this.player.weapon,
      };
      Object.assign(this.player, actor(740, 452), inventory);
      this.player.inv = 2;
      this.deaths++;
      this.projectiles = [];
      this.event('death', `Осталось жизней: ${arena.lives} / 3`);
      return;
    }
    Object.assign(this.player, actor());
    if (this.level.vinePickup) this.level.vinePickup.taken = false;
    this.player.inv = 2;
    this.deaths++;
    this.projectiles = [];
    this.level.chests.forEach(c => (c.open = false));
    this.event('death', 'Снова в путь. Сундуки обновлены.');
  }
  damage(a, amount, dir) {
    if (a.inv > 0 || a.hp <= 0 || a.dormant) return false;
    a.hp = Math.max(0, a.hp - amount);
    a.inv = 0.65;
    a.kb = dir * (a.kind === 'snake' ? 130 : 390);
    a.vy = a.kind === 'snake' ? -90 : -260;
    a.ground = false;
    this.effects.push({ x: a.x + 13, y: a.y + 20, t: 0.4, color: '#f4d9af' });
    this.event(a === this.player ? 'hit' : a.kind === 'snake' ? 'snake' : 'mobHit');
    if (a !== this.player && a.hp === 0) {
      a.respawn = a.permanent ? Infinity : 5;
      this.kills++;
      this.event('kill', a.kind === 'snake' ? 'Змея повержена' : 'Соперник сброшен с пути');
    }
    return true;
  }
  attack(a) {
    if (a.cooldown > 0 || a.hp <= 0) return;
    a.cooldown = a.weapon === 'bow' ? 0.62 : 0.38;
    a.swing = 0.2;
    this.event(a.weapon === 'bow' ? 'bow' : a === this.player ? 'attack' : 'guard');
    if (a.weapon === 'bow') {
      this.projectiles.push({
        x: a.x + 13 + a.dir * 20,
        y: a.y + 16,
        vx: a.dir * 700,
        vy: -35,
        owner: a,
        life: 2.2,
      });
      return;
    }
    const reach = a.weapon === 'sword' ? 75 : a.weapon === 'pickaxe' ? 65 : 44;
    const hit = { x: a.dir > 0 ? a.x + a.w : a.x - reach, y: a.y - 5, w: reach, h: a.h + 10 };
    for (const enemy of a === this.player ? this.level.bots.filter(b => !b.dormant) : [this.player])
      if (overlap(hit, enemy))
        this.damage(enemy, a.weapon === 'sword' ? 34 : a.weapon === 'pickaxe' ? 25 : 18, a.dir);
  }
  move(a, dt, input) {
    a.inv = Math.max(0, a.inv - dt);
    a.cooldown = Math.max(0, a.cooldown - dt);
    a.swing = Math.max(0, a.swing - dt);
    const solid = this.level.platforms.filter(p => !p.disabled);
    const feet = a.y + a.h;
    const desired = a.kind === 'snake' ? 22 : bodyHeight(input.crouch);
    if (desired < a.h) {
      a.h = desired;
      a.y = feet - desired;
    } else if (
      desired > a.h &&
      !solid.some(p => overlap({ x: a.x, y: feet - desired, w: a.w, h: desired }, p))
    ) {
      a.h = desired;
      a.y = feet - desired;
    }
    if (a.ground) a.lastWall = 0;
    updateJumpTimers(a, input.jump, dt);
    if (startJump(a) && a === this.player) this.event('jump');
    if (
      a.buffer > 0 &&
      a.wallSide &&
      a.wallSide !== a.lastWall &&
      a.pickaxe &&
      a.weapon === 'pickaxe' &&
      !a.ground
    ) {
      a.vy = PHYSICS.jumpVelocity;
      a.kb = -a.wallSide * 400;
      a.vx = -a.wallSide * 220;
      a.lastWall = a.wallSide;
      a.buffer = 0;
      a.wallSide = 0;
      this.event('jump');
    }
    const speed = a.kind === 'snake' ? 95 : walkSpeed(a.h === PHYSICS.crouchHeight);
    const target = (input.right ? 1 : 0) - (input.left ? 1 : 0);
    if (target) a.dir = target;
    a.vx = accelerate(
      a.vx,
      target,
      speed,
      a.ground ? (a.onIce ? PHYSICS.iceAccel : PHYSICS.groundAccel) : PHYSICS.airAccel,
      dt,
    );
    a.kb *= Math.exp(-5 * dt);
    a.walk += Math.abs(a.vx) * dt * 0.065;
    a.wallSide = 0;
    a.x += (a.vx + a.kb) * dt;
    for (const p of solid)
      if (overlap(a, p)) {
        if (a.vx + a.kb > 0) {
          a.x = p.x - a.w;
          if (p.climb) a.wallSide = 1;
        } else if (a.vx + a.kb < 0) {
          a.x = p.x + p.w;
          if (p.climb) a.wallSide = -1;
        }
        a.vx = 0;
        a.kb = 0;
      }
    if (a.wallSide && a.pickaxe && a.weapon === 'pickaxe' && a.vy > 90) a.vy = 90;
    a.x = Math.max(0, Math.min(WORLD.width - a.w, a.x));
    a.vy = applyGravity(a.vy, dt);
    a.y += a.vy * dt;
    a.ground = false;
    a.onIce = false;
    for (const p of solid)
      if (overlap(a, p)) {
        if (a.vy >= 0) {
          a.y = p.y - a.h;
          a.ground = true;
          a.onIce = !!p.ice;
          if (p.moving) a.x += p.dx || 0;
        } else a.y = p.y + p.h;
        a.vy = 0;
      }
  }
  step(dt, input = {}) {
    if (this.won || this.lost) return;
    dt = Math.min(dt, 1 / 30);
    this.time += dt;
    const l = this.level,
      p = this.player;
    for (const plat of l.platforms)
      if (plat.moving) {
        const old = plat.x;
        plat.x = plat.baseX + Math.sin(this.time * 0.7) * 36;
        plat.dx = plat.x - old;
      }
    const jump = !!input.jump && !this.previousJump;
    this.previousJump = !!input.jump;
    if (!vineMovement(this, dt, input, jump)) this.move(p, dt, { ...input, jump });
    if (input.slot) this.selectWeapon(input.slot);
    if (input.attack) {
      if (p.weapon === 'vine') {
        if (!this.previousAttack) throwVine(this, input.aim);
      } else this.attack(p);
    }
    this.previousAttack = !!input.attack;
    if (input.use && !this.previousUse) {
      const pickup = l.vinePickup;
      if (pickup && !pickup.taken && Math.hypot(p.x - pickup.x, p.y - pickup.y) < 85) {
        pickup.taken = true;
        p.vine = true;
        this.event('chest', 'Лиана найдена · 5 — взять · мышь — прицел · ЛКМ / J — бросить');
      }
      const chest = l.chests.find(c => !c.open && Math.hypot(c.x - p.x, c.y - p.y) < 85);
      if (chest) {
        chest.open = true;
        if (chest.weapon === 'heal') {
          p.hp = 100;
          p.poisonTime = 0;
          p.poisonTick = 0;
          this.event('chest', 'Здоровье восстановлено');
        } else {
          p[chest.weapon] = true;
          p.weapon = chest.weapon;
          this.event(
            'chest',
            chest.weapon === 'sword'
              ? 'Меч найден · J / ЛКМ — удар'
              : chest.weapon === 'pickaxe'
                ? 'Кирка найдена · 4 — взять · прыгай от стены к стене'
                : 'Лук найден · J / ЛКМ — выстрел',
          );
        }
      }
    }
    this.previousUse = !!input.use;
    for (const b of l.bots) {
      if (b.dormant) {
        if (b.kind === 'snake') {
          const home = l.platforms[b.home];
          if (
            p.ground &&
            Math.abs(p.y + p.h - home.y) < 2 &&
            p.x + p.w > home.x &&
            p.x < home.x + home.w
          ) {
            b.dormant = false;
            b.emerging = 1;
            b.dir = p.x > b.x ? 1 : -1;
            this.event('snake', 'Что-то шевелится в дупле… Осторожно, ядовитая змея!');
          }
        }
        continue;
      }
      if (b.hp <= 0) {
        if (b.permanent) continue;
        b.respawn -= dt;
        if (b.respawn <= 0) {
          const home = l.platforms[b.home];
          Object.assign(b, actor(home.x + 100, home.y - 48), { respawn: 0 });
        }
        continue;
      }
      if (b.kind === 'snake') {
        const home = l.platforms[b.home];
        if (b.emerging > 0) {
          b.emerging = Math.max(0, b.emerging - dt);
          b.inv = Math.max(0, b.inv - dt);
          b.x += b.dir * 20 * dt;
          continue;
        }
        const sameLevel = Math.abs(p.y + p.h - (b.y + b.h)) < 55,
          delta = p.x - b.x;
        b.dir = delta >= 0 ? 1 : -1;
        const close = sameLevel && Math.abs(delta) < 58;
        const follow = sameLevel && !close && b.cooldown < 1.1;
        this.move(b, dt, {
          left: follow && delta < 0 && b.x > home.x + 8,
          right: follow && delta > 0 && b.x + b.w < home.x + home.w - 8,
        });
        b.x = Math.max(home.x + 4, Math.min(home.x + home.w - b.w - 4, b.x));
        if (close && b.cooldown <= 0) {
          b.windup += dt;
          if (b.windup >= 0.65) {
            this.event('bite');
            if (this.damage(p, 8, b.dir)) {
              p.poisonTime = 4;
              p.poisonTick = 0;
              this.event('poison', 'Отравление: 4 секунды. Лечебный сундук снимает яд.');
            }
            b.cooldown = 2.2;
            b.windup = 0;
            b.swing = 0.3;
          }
        } else b.windup = 0;
        if (b.y > WORLD.height) b.hp = 0;
        continue;
      }
      const home = l.platforms[b.home];
      const near =
        Math.abs(p.y - b.y) < 65 && Math.abs(p.x - b.x) < (b.role === 'archer' ? 440 : 190);
      let dir = near ? Math.sign(p.x - b.x) : b.dir;
      if (b.x < home.x + 12) dir = 1;
      if (b.x > home.x + home.w - 40) dir = -1;
      this.move(b, dt, {
        left: dir < 0 && !(near && b.role === 'archer'),
        right: dir > 0 && !(near && b.role === 'archer'),
      });
      b.weapon =
        b.role === 'archer' ? 'bow' : b.role === 'guard' ? 'sword' : b.brain % 2 ? 'sword' : 'fist';
      if (near && Math.abs(p.x - b.x) < (b.role === 'archer' ? 440 : 72)) {
        b.dir = Math.sign(p.x - b.x) || 1;
        this.attack(b);
      }
      if (b.y > WORLD.height) {
        b.hp = 0;
        b.respawn = 3;
      }
    }
    if (l.bots.some(b => b.towerGuard && b.hp <= 0))
      for (const platform of l.platforms) if (platform.towerExit) platform.disabled = false;
    const arena = l.arena;
    if (arena) {
      const sand = l.platforms[arena.sand];
      if (
        arena.state === 'waiting' &&
        p.ground &&
        Math.abs(p.y + p.h - sand.y) < 2 &&
        p.x + p.w > sand.x &&
        p.x < sand.x + sand.w
      ) {
        arena.state = 'crumbling';
        arena.timer = 0.7;
        for (const index of arena.barrier) l.platforms[index].disabled = false;
        p.sword = true;
        if (p.weapon === 'fist') p.weapon = 'sword';
        this.event('chest', 'Песок осыпается! Победи трёх стражей, чтобы открыть выход.');
      }
      if (arena.state === 'crumbling') {
        arena.timer -= dt;
        if (arena.timer <= 0) {
          arena.state = 'active';
          sand.disabled = true;
          l.platforms[arena.oldTop].disabled = true;
          arena.guards.forEach(b => (b.dormant = false));
        }
      }
      if (arena.state === 'active' && arena.guards.every(b => b.hp <= 0)) {
        arena.state = 'cleared';
        for (const index of arena.barrier) l.platforms[index].disabled = true;
        for (const index of arena.exits) l.platforms[index].disabled = false;
        this.event('chest', 'Стражи повержены. Лестница к выходу открыта!');
      }
    }
    if (l.iceCrawl && overlap(p, l.iceCrawl)) this.damage(p, 15, p.dir);
    for (const tip of l.underIce) {
      const plat = l.platforms[tip.platform];
      if (overlap(p, { x: plat.x + tip.offset + 2, y: plat.y + plat.h, w: tip.w - 4, h: tip.h }))
        this.damage(p, 15, p.x < plat.x + tip.offset ? -1 : 1);
    }
    for (const s of l.spikes) if (overlap(p, s)) this.damage(p, 25, p.x < s.x ? -1 : 1);
    for (const s of l.saws) {
      s.x = s.baseX + Math.sin(this.time * 1.6) * 90;
      if (overlap(p, { x: s.x - s.r, y: s.y - s.r, w: s.r * 2, h: s.r * 2 }))
        this.damage(p, 30, p.x < s.x ? -1 : 1);
    }
    for (const wind of l.winds) if (overlap(p, wind) && !p.ground) p.vx += wind.force * dt;
    for (const f of l.flames) {
      const phase = (this.time + f.phase) % 4;
      f.active = phase >= 2;
      f.warning = phase >= 1.2 && phase < 2;
      if (f.active && overlap(p, f)) this.damage(p, 28, p.x < f.x ? -1 : 1);
    }
    for (const ice of l.icicles) {
      ice.cooldown -= dt;
      if (
        !ice.falling &&
        ice.cooldown <= 0 &&
        Math.abs(p.x - ice.x) < 100 &&
        p.y > ice.originY &&
        p.y < ice.endY + 80
      )
        ice.falling = true;
      if (ice.falling) {
        ice.vy += 1000 * dt;
        ice.y += ice.vy * dt;
        if (overlap(p, { x: ice.x - 10, y: ice.y, w: 20, h: 38 }))
          this.damage(p, 25, p.x < ice.x ? -1 : 1);
        if (ice.y >= ice.endY) {
          ice.y = ice.originY;
          ice.vy = 0;
          ice.falling = false;
          ice.cooldown = 2.5;
        }
      }
    }
    for (const arrow of this.projectiles) {
      arrow.life -= dt;
      const oldX = arrow.x;
      arrow.x += arrow.vx * dt;
      arrow.y += arrow.vy * dt;
      arrow.vy += 180 * dt;
      const box = {
        x: Math.min(oldX, arrow.x),
        y: arrow.y - 3,
        w: Math.abs(arrow.x - oldX) + 12,
        h: 6,
      };
      if (l.platforms.some(s => !s.disabled && overlap(box, s))) arrow.life = 0;
      if (arrow.life > 0)
        for (const enemy of arrow.owner === p ? l.bots : [p])
          if (!enemy.dormant && enemy.hp > 0 && overlap(box, enemy)) {
            this.damage(enemy, 27, Math.sign(arrow.vx));
            arrow.life = 0;
            break;
          }
    }
    if (p.poisonTime > 0) {
      const poisonedDt = Math.min(dt, p.poisonTime);
      p.poisonTime = Math.max(0, p.poisonTime - dt);
      p.poisonTick += poisonedDt;
      while (p.poisonTick >= 1 - 1e-8) {
        p.poisonTick = Math.max(0, p.poisonTick - 1);
        p.hp = Math.max(0, p.hp - 10);
      }
      if (p.poisonTime < 1e-8) p.poisonTime = 0;
    }
    this.projectiles = this.projectiles.filter(a => a.life > 0);
    this.effects = this.effects.filter(e => (e.t -= dt) > 0);
    if (p.hp <= 0 || p.y > WORLD.height || (this.theme === 2 && p.y + p.h >= 2980)) this.respawn();
    this.maxHeight = Math.max(this.maxHeight, Math.max(0, WORLD.startY - (p.y + p.h)));
    if (
      overlap(p, l.goal) &&
      (!l.arena || l.arena.state === 'cleared') &&
      !l.bots.some(b => b.towerGuard && b.hp > 0)
    ) {
      this.won = true;
      this.event('win');
    }
  }
}
