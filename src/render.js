import { LABELS } from './controls.js';
import { THEMES, WORLD } from './levels.js';
const poly = (c, pts, color) => {
  c.fillStyle = color;
  c.beginPath();
  pts.forEach((p, i) => (i ? c.lineTo(...p) : c.moveTo(...p)));
  c.closePath();
  c.fill();
};
export class Renderer {
  /** Drawing-only renderer for an existing 2D context (used by the online client for characters). */
  static forContext(ctx) {
    const renderer = Object.create(Renderer.prototype);
    renderer.c = ctx;
    return renderer;
  }
  constructor(canvas) {
    this.canvas = canvas;
    this.c = canvas.getContext('2d');
    this.camera = { x: 0, y: 2100 };
    this.shake = 0;
    this.resize();
  }
  startTransition(from, to, time) {
    const snapshot = document.createElement('canvas');
    snapshot.width = this.canvas.width;
    snapshot.height = this.canvas.height;
    snapshot.getContext('2d').drawImage(this.canvas, 0, 0);
    this.transition = { from, to, time, dir: Math.sign(to - from), snapshot };
  }
  menuFrame(theme, t) {
    const tr = this.transition;
    if (!tr || t - tr.time >= 1.6) {
      this.transition = null;
      this.background(theme, t, true);
      return;
    }
    const u = Math.max(0, (t - tr.time) / 1.6),
      e = u * u * (3 - 2 * u),
      c = this.c,
      w = this.w,
      h = this.h;
    const g = c.createLinearGradient(0, 0, w, h);
    g.addColorStop(0, THEMES[tr.from].fog);
    g.addColorStop(1, THEMES[tr.to].fog);
    c.fillStyle = g;
    c.fillRect(0, 0, w, h);
    c.save();
    c.filter = `blur(${Math.sin(u * Math.PI) * 15}px)`;
    c.drawImage(tr.snapshot, -tr.dir * e * w * 1.15, 0, w, h);
    c.translate(tr.dir * (1 - e) * w * 1.15, 0);
    this.background(theme, t, true);
    c.restore();
    c.fillStyle = `rgba(225,239,235,${Math.sin(u * Math.PI) * 0.14})`;
    c.fillRect(0, 0, w, h);
  }
  resize() {
    this.w = innerWidth;
    this.h = innerHeight;
    const d = Math.min(devicePixelRatio || 1, 2);
    this.canvas.width = this.w * d;
    this.canvas.height = this.h * d;
    this.c.setTransform(d, 0, 0, d, 0, 0);
    // Phones (`compact`) show a smaller slice of the world so the hero stays readable.
    this.scale = this.compact
      ? Math.max(0.55, Math.min(1, this.w / 1000, this.h / 540))
      : Math.max(0.55, Math.min(1, this.w / 1200, this.h / 780));
  }
  background(theme, t, menu) {
    const c = this.c,
      w = this.w,
      h = this.h;
    const g = c.createLinearGradient(0, 0, 0, h);
    THEMES[theme].sky.forEach((v, i) => g.addColorStop(i / 2, v));
    c.fillStyle = g;
    c.fillRect(0, 0, w, h);
    const sunX = w * 0.76,
      sunY = h * 0.25;
    const glow = c.createRadialGradient(sunX, sunY, 10, sunX, sunY, h * 0.4);
    glow.addColorStop(0, '#ffecd640');
    glow.addColorStop(1, '#ffecd600');
    c.fillStyle = glow;
    c.fillRect(0, 0, w, h);
    c.fillStyle = '#efebcf99';
    c.beginPath();
    c.arc(sunX, sunY, theme === 1 ? 39 : 49, 0, Math.PI * 2);
    c.fill();
    for (let layer = 0; layer < 3; layer++) {
      const pts = [[-100, h]];
      for (let i = 0; i <= 18; i++) {
        const x = (i * w) / 15 - 100;
        const peak =
          h * (0.32 + layer * 0.15) +
          Math.sin(i * 2.12 + layer * 4) * h * 0.12 +
          Math.sin(i * 4.4) * h * 0.08;
        pts.push([x, peak + (menu ? 0 : this.camera.y * 0.012 * (layer + 1))]);
      }
      pts.push([w + 200, h]);
      poly(c, pts, THEMES[theme].mountains[layer]);
    }
    // Each biome has its own skyline.
    if (theme === 0) {
      c.fillStyle = THEMES[theme].mountains[1];
      for (const [x, y, s] of [
        [0.68, 0.3, 1],
        [0.83, 0.39, 0.8],
        [0.93, 0.49, 0.7],
      ]) {
        const tx = w * x,
          ty = h * y;
        c.fillRect(tx, ty, 48 * s, h);
        for (let i = 0; i < 3; i++) c.fillRect(tx + i * 18 * s, ty - 12 * s, 12 * s, 18 * s);
        c.fillStyle = THEMES[theme].sky[1];
        c.fillRect(tx + 18 * s, ty + 28 * s, 10 * s, 25 * s);
        c.fillStyle = THEMES[theme].mountains[1];
      }
      c.strokeStyle = THEMES[theme].mountains[1];
      c.lineWidth = 3;
      c.beginPath();
      c.moveTo(w * 0.71, h * 0.4);
      c.quadraticCurveTo(w * 0.79, h * 0.53, w * 0.85, h * 0.47);
      c.stroke();
    } else if (theme === 1) {
      for (let i = 0; i < 7; i++) {
        const x = w * (0.3 + i * 0.13),
          y = h * (0.3 + (i % 3) * 0.08);
        poly(
          c,
          [
            [x - 110, h],
            [x, y],
            [x + 140, h],
          ],
          '#7196b1',
        );
        poly(
          c,
          [
            [x - 35, y + 95],
            [x, y],
            [x + 40, y + 105],
            [x + 9, y + 74],
            [x - 7, y + 92],
          ],
          '#e0f4f5',
        );
      }
      c.save();
      c.globalAlpha = 0.22;
      c.strokeStyle = '#99ffe3';
      c.lineWidth = 28;
      for (let i = 0; i < 3; i++) {
        c.beginPath();
        c.moveTo(w * 0.3, h * (0.1 + i * 0.06));
        c.bezierCurveTo(w * 0.6, h * 0.36, w * 0.72, -h * 0.1, w, h * 0.2);
        c.stroke();
      }
      c.restore();
    } else {
      poly(
        c,
        [
          [w * 0.42, h],
          [w * 0.7, h * 0.28],
          [w * 0.78, h * 0.28],
          [w * 1.03, h],
        ],
        '#372734',
      );
      poly(
        c,
        [
          [w * 0.7, h * 0.28],
          [w * 0.735, h * 0.35],
          [w * 0.78, h * 0.28],
        ],
        '#ff9a51',
      );
      c.strokeStyle = '#eb7c45';
      c.lineWidth = 8;
      c.beginPath();
      c.moveTo(w * 0.74, h * 0.34);
      c.lineTo(w * 0.72, h * 0.48);
      c.lineTo(w * 0.81, h * 0.69);
      c.lineTo(w * 0.78, h);
      c.stroke();
      for (let i = 0; i < 4; i++) {
        const x = w * (0.51 + i * 0.15),
          y = h * (0.47 + (i % 2) * 0.1);
        c.fillStyle = '#302633';
        c.fillRect(x, y, 65, h);
        poly(
          c,
          [
            [x - 12, y],
            [x + 32, y - 75],
            [x + 77, y],
          ],
          '#302633',
        );
        c.fillStyle = '#ffac6455';
        c.fillRect(x + 23, y + 30, 18, 55);
      }
    }
    if (menu) this.menuLandscape(theme, t);
  }
  menuLandscape(theme, t) {
    const c = this.c,
      w = this.w,
      h = this.h,
      p = THEMES[theme];
    const islands = [
      { x: w * 0.64, y: h * 0.61, ww: w * 0.17, hh: h * 0.22 },
      { x: w * 0.87, y: h * 0.45, ww: w * 0.15, hh: h * 0.25 },
      { x: w * 0.49, y: h * 0.79, ww: w * 0.12, hh: h * 0.2 },
    ];
    for (const a of islands) {
      poly(
        c,
        [
          [a.x, a.y],
          [a.x + a.ww, a.y - 10],
          [a.x + a.ww * 0.94, a.y + a.hh * 0.25],
          [a.x + a.ww * 0.65, a.y + a.hh],
          [a.x + a.ww * 0.48, a.y + a.hh * 0.62],
          [a.x + a.ww * 0.24, a.y + a.hh * 0.8],
          [a.x + a.ww * 0.1, a.y + a.hh * 0.28],
        ],
        p.stone,
      );
      poly(
        c,
        [
          [a.x, a.y],
          [a.x + a.ww, a.y - 10],
          [a.x + a.ww * 0.9, a.y + 10],
          [a.x + a.ww * 0.15, a.y + 14],
        ],
        p.edge,
      );
      c.strokeStyle = '#142c3355';
      c.lineWidth = 2;
      for (let i = 0; i < 5; i++) {
        c.beginPath();
        c.moveTo(a.x + a.ww * (0.2 + i * 0.15), a.y + 18);
        c.lineTo(a.x + a.ww * (0.28 + i * 0.11), a.y + a.hh * (0.4 + Math.sin(i) * 0.1));
        c.stroke();
      }
    }
    const x = w * 0.735,
      y = h * 0.608;
    this.biomeProp(theme, x + w * 0.035, y - 4, 1.3, p);
    this.character(
      {
        x: x - 20,
        y: y - 64,
        w: 26,
        h: 48,
        dir: 1,
        vx: 0,
        vy: 0,
        walk: 0,
        inv: 0,
        swing: 0,
        weapon: 'sword',
        hp: 100,
      },
      t,
      1.35,
    );
    c.fillStyle = p.accent;
    c.font = '30px Georgia';
    c.fillText('♛', w * 0.93, h * 0.45 - 29 + Math.sin(t) * 4);
    // Foreground trees.
    this.biomeProp(theme, w * 0.97, h * 0.75, 2.4, p);
    this.biomeProp(theme, w * 0.58, h * 0.97, 1.3, p);
  }
  biomeProp(theme, x, y, s, p) {
    if (theme === 0) {
      this.tree(x, y, s, p);
      return;
    }
    const c = this.c;
    c.save();
    c.translate(x, y);
    c.scale(s, s);
    if (theme === 1) {
      for (const [dx, hh] of [
        [-19, 55],
        [0, 105],
        [23, 72],
      ]) {
        poly(
          c,
          [
            [dx - 15, 0],
            [dx - 10, -hh * 0.8],
            [dx, -hh],
            [dx + 14, -hh * 0.77],
            [dx + 18, 0],
          ],
          '#85bdcf',
        );
        poly(
          c,
          [
            [dx, 0],
            [dx, -hh],
            [dx + 14, -hh * 0.77],
            [dx + 18, 0],
          ],
          '#d1f0f4',
        );
      }
    } else {
      c.fillStyle = '#332c36';
      c.fillRect(-20, -98, 40, 98);
      poly(
        c,
        [
          [-28, -98],
          [0, -131],
          [28, -98],
        ],
        '#49353e',
      );
      c.fillStyle = '#ffac61';
      c.fillRect(-4, -74, 8, 40);
      c.strokeStyle = '#ed8b55';
      c.lineWidth = 2;
      c.beginPath();
      c.moveTo(-10, -15);
      c.lineTo(4, -33);
      c.lineTo(10, 0);
      c.stroke();
    }
    c.restore();
  }
  tree(x, y, s, p) {
    const c = this.c;
    c.save();
    c.translate(x, y);
    c.scale(s, s);
    c.strokeStyle = '#293f3f';
    c.lineWidth = 9;
    c.beginPath();
    c.moveTo(0, 5);
    c.bezierCurveTo(-7, -35, 5, -50, -7, -82);
    c.stroke();
    c.lineWidth = 4;
    c.beginPath();
    c.moveTo(0, -38);
    c.lineTo(28, -67);
    c.moveTo(-3, -53);
    c.lineTo(-27, -72);
    c.stroke();
    for (const [a, b, r] of [
      [-25, -80, 24],
      [21, -80, 28],
      [-6, -101, 27],
    ]) {
      c.fillStyle = p.mountains[2];
      c.beginPath();
      c.ellipse(a, b, r * 1.3, r * 0.75, -0.15, 0, 7);
      c.fill();
      c.fillStyle = p.edge + '55';
      c.beginPath();
      c.ellipse(a - 3, b - 9, r * 0.95, r * 0.3, -0.1, 0, 7);
      c.fill();
    }
    c.restore();
  }
  ancientTree(tree, t, p) {
    const c = this.c;
    c.save();
    c.translate(tree.x, tree.y);
    // Tall twisted silhouette, hollow trunk, hanging vines and faint rune lights.
    const glow = c.createRadialGradient(0, -90, 5, 0, -90, 130);
    glow.addColorStop(0, '#7da68b22');
    glow.addColorStop(1, '#071c2100');
    c.fillStyle = glow;
    c.fillRect(-145, -240, 290, 260);
    c.strokeStyle = '#132c31';
    c.lineCap = 'round';
    c.lineWidth = 24;
    c.beginPath();
    c.moveTo(0, 0);
    c.bezierCurveTo(-33, -60, 30, -107, -7, -173);
    c.stroke();
    c.lineWidth = 12;
    for (const side of [-1, 1]) {
      c.beginPath();
      c.moveTo(0, -76);
      c.bezierCurveTo(side * 34, -117, side * 54, -95, side * 77, -153);
      c.stroke();
      c.lineWidth = 6;
      c.beginPath();
      c.moveTo(side * 50, -118);
      c.lineTo(side * 83, -121);
      c.lineTo(side * 101, -151);
      c.stroke();
      c.lineWidth = 12;
    }
    for (const [x, y, rx, ry] of [
      [-65, -156, 57, 27],
      [58, -160, 61, 31],
      [-8, -194, 69, 33],
      [7, -147, 72, 26],
    ]) {
      c.fillStyle = '#193b3b';
      c.beginPath();
      c.ellipse(x, y, rx, ry, -0.15, 0, 7);
      c.fill();
      c.strokeStyle = '#73998544';
      c.lineWidth = 2;
      c.beginPath();
      c.ellipse(x - 6, y - 9, rx * 0.7, ry * 0.35, -0.15, Math.PI, Math.PI * 2);
      c.stroke();
    }
    c.strokeStyle = '#486f5b';
    c.lineWidth = 2;
    for (let i = 0; i < 7; i++) {
      const x = -85 + i * 27;
      c.beginPath();
      c.moveTo(x, -149);
      c.quadraticCurveTo(x + Math.sin(t + i) * 9, -107, x + 5, -65 - (i % 3) * 14);
      c.stroke();
    }
    c.fillStyle = '#071a21';
    c.beginPath();
    c.ellipse(0, -19, 15, 24, 0.2, 0, 7);
    c.fill();
    c.strokeStyle = '#456755';
    c.lineWidth = 3;
    c.stroke();
    c.strokeStyle = '#31564c';
    c.lineWidth = 6;
    for (const dx of [-42, -24, 30, 49]) {
      c.beginPath();
      c.moveTo(0, -6);
      c.quadraticCurveTo(dx * 0.5, -15, dx, 0);
      c.stroke();
    }
    for (let i = 0; i < 8; i++) {
      c.fillStyle = '#b9dc9b88';
      c.beginPath();
      c.arc(
        Math.sin(t * 0.4 + i * 4) * 95,
        -65 - ((i * 23) % 130) + Math.sin(t + i) * 4,
        1.6,
        0,
        7,
      );
      c.fill();
    }
    c.restore();
  }
  snake(a, t) {
    const c = this.c;
    c.save();
    c.translate(a.x + a.w / 2, a.y + a.h);
    c.scale(a.dir, 1);
    if (a.emerging > 0) {
      c.globalAlpha = 1 - a.emerging;
      c.translate(-a.emerging * 22, -a.emerging * 12);
    }
    c.strokeStyle = a.windup > 0 ? '#e5c979' : '#92bf70';
    c.lineWidth = 10;
    c.lineCap = 'round';
    c.beginPath();
    c.moveTo(-24, -3);
    c.bezierCurveTo(-10, -13 + Math.sin(t * 8) * 3, 3, 3, 10, -7);
    c.lineTo(a.swing > 0 ? 30 : 15, -18 - Math.sin(t * 3) * 2);
    c.stroke();
    c.fillStyle = '#bfd992';
    c.beginPath();
    c.ellipse(a.swing > 0 ? 31 : 17, -20, 8, 5, 0, 0, 7);
    c.fill();
    c.fillStyle = '#18342b';
    c.fillRect(a.swing > 0 ? 33 : 19, -23, 2, 2);
    if (a.windup > 0) {
      c.fillStyle = '#ffe19d';
      c.font = 'bold 18px Arial';
      c.fillText('!', 11, -37);
    }
    c.restore();
  }
  character(a, t, scale = 1) {
    const c = this.c;
    if (a.hp <= 0 || a.dormant) return;
    if (a.kind === 'snake') {
      this.snake(a, t);
      return;
    }
    c.save();
    c.translate(a.x + a.w / 2, a.y + a.h);
    c.scale(a.dir * scale, scale);
    if (a.inv > 0 && Math.floor(t * 15) % 2) c.globalAlpha = 0.45;
    const crouch = a.h < 40,
      bob = a.ground ? Math.sin(a.walk * 2) * 1.3 : 0;
    const walk = Math.abs(a.vx) > 15 ? Math.sin(a.walk) * 7 : 0;
    const hh = crouch ? 28 : 48;
    // Scarf, articulated legs, tunic, hood and face.
    poly(
      c,
      [
        [-4, -hh + 13],
        [-24 - Math.sin(t * 5) * 4, -hh + 19],
        [-17, -hh + 25],
        [2, -hh + 20],
      ],
      a.color || '#dce994',
    );
    c.strokeStyle = '#14262f';
    c.lineWidth = 7;
    c.lineCap = 'round';
    c.beginPath();
    c.moveTo(-5, -14);
    c.lineTo(-6 + walk, -3);
    c.moveTo(5, -14);
    c.lineTo(6 - walk, -3);
    c.stroke();
    c.fillStyle = a.color || '#bdcca0';
    c.fillRect(-10, -hh + 16 + bob, 20, hh - 28);
    c.fillStyle = '#263b42';
    c.fillRect(-11, -18, 22, 5);
    c.fillStyle = '#25404b';
    c.beginPath();
    c.arc(0, -hh + 10 + bob, 12, Math.PI, Math.PI * 3);
    c.fill();
    c.fillStyle = '#e6c6a1';
    c.fillRect(2, -hh + 7 + bob, 9, 9);
    c.fillStyle = '#162e3a';
    c.fillRect(7, -hh + 8 + bob, 3, 3);
    c.fillStyle = '#aec4b0';
    c.fillRect(-10, -hh + 1 + bob, 14, 4);
    c.strokeStyle = a.color || '#aabc90';
    c.lineWidth = 6;
    c.beginPath();
    c.moveTo(5, -hh + 23);
    c.lineTo(a.swing > 0 ? 23 : 13, -hh + (a.swing > 0 ? 18 : 31));
    c.stroke();
    if (a.weapon === 'sword') {
      c.save();
      c.translate(14, -hh + 28);
      c.rotate(a.swing > 0 ? 1.25 : -0.35);
      c.fillStyle = '#eeeacf';
      c.fillRect(-2, -33, 4, 34);
      c.fillStyle = '#c5b274';
      c.fillRect(-9, -3, 18, 4);
      c.restore();
      if (a.swing > 0) {
        c.strokeStyle = '#eef6cbab';
        c.lineWidth = 3;
        c.beginPath();
        c.arc(10, -22, 54, -1.25, 0.8);
        c.stroke();
      }
    } else if (a.weapon === 'vine') {
      c.strokeStyle = '#c2d891';
      c.lineWidth = 3;
      c.beginPath();
      c.ellipse(17, -23, 8, 12, 0, 0, 7);
      c.stroke();
    } else if (a.weapon === 'pickaxe') {
      c.save();
      c.translate(12, -hh + 24);
      c.rotate(a.swing > 0 ? 1.1 : -0.3);
      c.strokeStyle = '#c7a376';
      c.lineWidth = 4;
      c.beginPath();
      c.moveTo(0, 12);
      c.lineTo(0, -24);
      c.stroke();
      c.strokeStyle = '#c1eaf0';
      c.lineWidth = 5;
      c.beginPath();
      c.moveTo(-15, -16);
      c.quadraticCurveTo(0, -34, 18, -18);
      c.stroke();
      c.restore();
    } else if (a.weapon === 'bow') {
      c.strokeStyle = '#dcc49d';
      c.lineWidth = 3;
      c.beginPath();
      c.arc(12, -26, 19, -1.4, 1.4);
      c.stroke();
      c.lineWidth = 1;
      c.beginPath();
      c.moveTo(15, -45);
      c.lineTo(15, -7);
      c.stroke();
    }
    c.restore();
  }
  draw(game, t, menu, settings) {
    if (menu) this.menuFrame(game.theme, t);
    else this.background(game.theme, t, false);
    const c = this.c,
      palette = THEMES[game.theme];
    if (!menu) {
      const p = game.player,
        s = this.scale;
      const targetX = Math.max(0, Math.min(WORLD.width - this.w / s, p.x - (this.w / s) * 0.46));
      const targetY = Math.max(
        game.level.summit - 250,
        Math.min(3050 - this.h / s, p.y - (this.h / s) * 0.55),
      );
      this.camera.x += (targetX - this.camera.x) * 0.09;
      this.camera.y += (targetY - this.camera.y) * 0.09;
      c.save();
      c.scale(s, s);
      const shake = settings.shake ? this.shake : 0;
      c.translate(-this.camera.x + Math.sin(t * 89) * shake, -this.camera.y);
      this.shake *= 0.85;
      for (const plat of game.level.platforms) {
        if (plat.disabled) continue;
        c.fillStyle = plat.sand ? '#e3ba72' : palette.stone;
        c.fillRect(plat.x, plat.y, plat.w, plat.h);
        if (!plat.tunnel && !plat.climb && !plat.arenaWall && !plat.tower)
          poly(
            c,
            [
              [plat.x, plat.y + plat.h],
              [plat.x + plat.w, plat.y + plat.h],
              [plat.x + plat.w * 0.8, plat.y + plat.h + 28],
              [plat.x + plat.w * 0.3, plat.y + plat.h + 42],
            ],
            palette.mountains[2],
          );
        c.fillStyle = palette.edge;
        c.fillRect(plat.x - 3, plat.y, plat.w + 6, 5);
        if (plat.climb) {
          c.strokeStyle = '#d4f9ff88';
          for (let y = plat.y + 20; y < plat.y + plat.h; y += 45) {
            c.beginPath();
            c.moveTo(plat.x + 5, y);
            c.lineTo(plat.x + 25, y + 18);
            c.lineTo(plat.x + 13, y + 29);
            c.stroke();
          }
        }
        c.strokeStyle = '#b5c7ad20';
        c.lineWidth = 1;
        for (let k = 0; k < plat.w; k += 42) {
          c.strokeRect(plat.x + k, plat.y + 8, 40, 20);
        }
        if (!plat.tunnel && game.theme === 0) {
          for (let k = 6; k < plat.w; k += 17) {
            c.strokeStyle = palette.grass;
            c.beginPath();
            c.moveTo(plat.x + k, plat.y);
            c.lineTo(plat.x + k + Math.sin(k + t) * 3, plat.y - 4 - (k % 7));
            c.stroke();
          }
        }
        if (plat.ice) {
          c.fillStyle = '#dafaff88';
          c.fillRect(plat.x, plat.y, plat.w, 9);
          if (!plat.noUnderIce)
            for (let k = 10; k < plat.w; k += 35)
              poly(
                c,
                [
                  [plat.x + k, plat.y + plat.h],
                  [plat.x + k + 7, plat.y + plat.h + 24],
                  [plat.x + k + 14, plat.y + plat.h],
                ],
                '#a1dce6',
              );
        }
        if (game.theme === 2 && !plat.tunnel) {
          c.strokeStyle = '#f88e5666';
          c.beginPath();
          c.moveTo(plat.x + plat.w * 0.4, plat.y + 8);
          c.lineTo(plat.x + plat.w * 0.5, plat.y + 25);
          c.lineTo(plat.x + plat.w * 0.47, plat.y + 44);
          c.stroke();
        }
        if (plat.moving) {
          c.fillStyle = palette.accent;
          c.font = 'bold 16px Arial';
          c.fillText('↔', plat.x + plat.w / 2, plat.y + 20);
        }
      }
      // Spawn flag and mandatory crouch passage.
      c.strokeStyle = '#afc4a4';
      c.lineWidth = 3;
      c.beginPath();
      c.moveTo(145, 2760);
      c.lineTo(145, 2695);
      c.stroke();
      poly(
        c,
        [
          [145, 2695],
          [175, 2702],
          [145, 2717],
        ],
        palette.accent,
      );
      c.fillStyle = '#d7e4c5';
      c.font = 'bold 16px Arial';
      c.fillText('НАЧАЛО', 111, 2680);
      c.fillText(`${LABELS[settings.bindings?.crouch || 'KeyS']} · ПРИСЕСТЬ`, 320, 2703);
      for (const chest of game.level.chests) {
        c.fillStyle = chest.open ? '#4c4840' : '#996c3f';
        c.fillRect(chest.x, chest.y, 34, 24);
        c.fillStyle = chest.open ? '#313833' : '#bb9258';
        c.fillRect(chest.x - 2, chest.y - (chest.open ? 12 : 3), 38, 9);
        c.fillStyle = palette.accent;
        c.fillRect(chest.x + 14, chest.y + 5, 7, 9);
        if (!chest.open) {
          c.shadowColor = palette.accent;
          c.shadowBlur = 15;
          c.fillRect(chest.x + 15, chest.y + 8, 4, 4);
          c.shadowBlur = 0;
          if (Math.hypot(chest.x - p.x, chest.y - p.y) < 85) {
            c.fillStyle = '#f2f4d9';
            c.font = 'bold 16px Arial';
            c.fillText(
              `${LABELS[settings.bindings?.use || 'KeyE']} · ОТКРЫТЬ`,
              chest.x - 20,
              chest.y - 22,
            );
          }
        }
      }
      for (const spike of game.level.spikes)
        for (let k = 0; k < spike.w; k += 12)
          poly(
            c,
            [
              [spike.x + k, spike.y + 18],
              [spike.x + k + 6, spike.y],
              [spike.x + k + 12, spike.y + 18],
            ],
            '#d8c6b4',
          );
      for (const saw of game.level.saws) {
        c.strokeStyle = '#86938d';
        c.lineWidth = 2;
        c.beginPath();
        c.moveTo(saw.baseX, saw.y - 160);
        c.lineTo(saw.x, saw.y);
        c.stroke();
        c.save();
        c.translate(saw.x, saw.y);
        c.rotate(t * 4);
        const pts = [];
        for (let k = 0; k < 32; k++) {
          const r = k % 2 ? saw.r * 0.72 : saw.r;
          pts.push([Math.cos((k * Math.PI) / 16) * r, Math.sin((k * Math.PI) / 16) * r]);
        }
        poly(c, pts, '#c6cbc2');
        c.fillStyle = '#6b6b61';
        c.beginPath();
        c.arc(0, 0, 6, 0, 7);
        c.fill();
        c.restore();
      }
      for (const wind of game.level.winds) {
        c.fillStyle = '#a8eaff09';
        c.fillRect(wind.x, wind.y, wind.w, wind.h);
        c.strokeStyle = '#b8f6ff55';
        c.lineWidth = 2;
        for (let k = 0; k < 12; k++) {
          const x = wind.x + ((((k * 97 + t * wind.force) % wind.w) + wind.w) % wind.w),
            y = wind.y + 20 + k * 27;
          c.beginPath();
          c.moveTo(x, y);
          c.lineTo(x + Math.sign(wind.force) * 35, y);
          c.stroke();
        }
        c.fillStyle = '#dcf6ff';
        c.font = 'bold 16px Arial';
        c.fillText(wind.force > 0 ? 'ВЕТЕР →' : '← ВЕТЕР', wind.x + 30, wind.y + 30);
      }
      for (const ice of game.level.icicles) {
        c.strokeStyle = '#9ed8e455';
        c.beginPath();
        c.moveTo(ice.x, ice.originY);
        c.lineTo(ice.x, ice.endY);
        c.stroke();
        poly(
          c,
          [
            [ice.x - 11, ice.y],
            [ice.x + 11, ice.y],
            [ice.x, ice.y + 38],
          ],
          ice.falling ? '#ffffff' : '#b2ecff',
        );
      }
      for (const f of game.level.flames) {
        c.fillStyle = '#241b24';
        c.fillRect(f.x - 6, f.y + f.h - 6, f.w + 12, 10);
        if (f.active) {
          const glow = c.createLinearGradient(0, f.y, 0, f.y + f.h);
          glow.addColorStop(0, '#ffdb8566');
          glow.addColorStop(1, '#ff5c27');
          poly(
            c,
            [
              [f.x, f.y + f.h],
              [f.x + 5, f.y + 30],
              [f.x + 14, f.y + 45],
              [f.x + 22, f.y + Math.sin(t * 20) * 6],
              [f.x + 33, f.y + 35],
              [f.x + f.w, f.y + f.h],
            ],
            glow,
          );
        } else if (f.warning) {
          c.fillStyle = '#ffd794';
          c.font = 'bold 22px Arial';
          c.fillText('!', f.x + 15, f.y + f.h - 17);
          c.fillStyle = '#ff985e';
          c.fillRect(f.x, f.y + f.h - 5, f.w, 5);
        }
      }
      if (game.theme === 2) {
        const lava = c.createLinearGradient(0, 2980, 0, 3050);
        lava.addColorStop(0, '#ffb74c');
        lava.addColorStop(1, '#b63625');
        c.fillStyle = lava;
        c.fillRect(0, 2980, WORLD.width, 80);
      }
      const goal = game.level.goal;
      c.shadowColor = palette.accent;
      c.shadowBlur = 25;
      c.fillStyle = palette.accent;
      c.font = '48px Georgia';
      c.fillText('♛', goal.x - 3, goal.y + 40 + Math.sin(t * 2) * 5);
      c.shadowBlur = 0;
      c.font = 'bold 16px Arial';
      c.fillText('ВЕРШИНА', goal.x - 6, goal.y - 10);
      for (const anchor of game.level.anchors) {
        c.strokeStyle = '#d6e99a';
        c.lineWidth = 5;
        c.beginPath();
        c.arc(anchor.x, anchor.y, 17, 0, 7);
        c.stroke();
        c.fillStyle = '#d6e99a';
        c.font = 'bold 14px Arial';
        c.fillText('◉', anchor.x - 6, anchor.y + 5);
      }
      for (const vine of game.level.towerVines) {
        c.strokeStyle = '#83aa69';
        c.lineWidth = 5;
        c.beginPath();
        c.moveTo(vine.x, vine.top);
        c.lineTo(vine.x, vine.bottom);
        c.stroke();
        for (let y = vine.top + 20; y < vine.bottom; y += 24) {
          poly(
            c,
            [
              [vine.x, y],
              [vine.x - 11, y - 6],
              [vine.x - 8, y + 6],
            ],
            '#a3bb78',
          );
        }
      }
      for (const tower of game.level.platforms.filter(q => q.tower)) {
        c.fillStyle = '#52635f';
        c.fillRect(tower.x, tower.y, tower.w, tower.h);
        c.strokeStyle = '#9ea68e';
        c.lineWidth = 2;
        for (let y = tower.y; y < tower.y + tower.h; y += 32)
          for (let x = tower.x; x < tower.x + tower.w; x += 42) c.strokeRect(x, y, 42, 32);
        for (let x = tower.x; x < tower.x + tower.w; x += 34) {
          c.fillStyle = '#718176';
          c.fillRect(x, tower.y - 9, 22, 9);
        }
        c.fillStyle = '#233b3e';
        c.fillRect(tower.x + 65, tower.y + 80, 36, 60);
      }
      const pickup = game.level.vinePickup;
      if (pickup && !pickup.taken) {
        c.strokeStyle = '#bfd891';
        c.lineWidth = 4;
        c.beginPath();
        c.ellipse(pickup.x, pickup.y, 12, 15, 0, 0, 7);
        c.stroke();
        if (Math.hypot(p.x - pickup.x, p.y - pickup.y) < 85) {
          c.fillStyle = '#e0efb0';
          c.font = 'bold 15px Arial';
          c.fillText(
            `${LABELS[settings.bindings?.use || 'KeyE']} · ЛИАНА`,
            pickup.x - 35,
            pickup.y - 35,
          );
        }
      }
      const crawl = game.level.iceCrawl;
      if (crawl)
        for (let x = crawl.x; x < crawl.x + crawl.w; x += 13)
          poly(
            c,
            [
              [x, crawl.y],
              [x + 6, crawl.y + crawl.h],
              [x + 12, crawl.y],
            ],
            '#c5edf5',
          );
      if (p.rope) {
        c.strokeStyle = '#c2d891';
        c.lineWidth = 4;
        c.beginPath();
        c.moveTo(p.rope.anchor.x, p.rope.anchor.y);
        c.lineTo(p.x + p.w / 2, p.y + p.h / 2);
        c.stroke();
      }
      for (const tree of game.level.trees) this.ancientTree(tree, t, palette);
      if (game.theme === 1) {
        c.fillStyle = '#e2fbff';
        c.font = 'bold 17px Arial';
        c.fillText(
          `4 · КИРКА + ${LABELS[settings.bindings?.jump || 'KeyW']} · ОТ СТЕНЫ К СТЕНЕ`,
          650,
          275,
        );
        c.fillText('↖       ↗', 810, 120);
      }
      const arena = game.level.arena;
      if (arena) {
        const sand = game.level.platforms[arena.sand];
        c.font = 'bold 16px Arial';
        c.fillStyle = '#ffe1a0';
        if (arena.state === 'waiting') c.fillText('ЗЫБУЧИЕ ПЕСКИ', sand.x + 35, sand.y - 42);
        else if (arena.state === 'active' || arena.state === 'crumbling') {
          const left = arena.guards.filter(b => b.hp > 0).length;
          c.fillText(`СТРАЖИ: ${left} / 3 · ВЫХОД ЗАКРЫТ`, 785, 385);
          for (let i = 0; i < 55; i++) {
            const x = sand.x + ((i * 41) % sand.w),
              y = sand.y + ((t * 130 + i * 19) % 230);
            c.fillStyle = '#e5bb77a0';
            c.fillRect(x, y, 3, 5);
          }
        } else c.fillText('ВЫХОД ОТКРЫТ ↑', 840, 400);
      }
      for (const b of game.level.bots) {
        this.character(b, t);
        if (b.hp > 0 && !b.dormant) {
          c.fillStyle = '#1c2930';
          c.fillRect(b.x - 6, b.y - 14, 40, 4);
          c.fillStyle = b.color;
          c.fillRect(
            b.x - 6,
            b.y - 14,
            (40 * b.hp) / (b.kind === 'snake' ? 75 : b.arenaGuard ? 60 : 100),
            4,
          );
        }
      }
      this.character(p, t);
      // Draw health outside the character transform so facing and hit flashing never hide it.
      c.save();
      c.translate(p.x + p.w / 2, p.y - 18);
      c.scale(1 / s, 1 / s);
      c.fillStyle = '#0c1b25e8';
      c.fillRect(-40, -25, 80, 34);
      c.fillStyle = '#f4f7df';
      c.font = 'bold 14px Arial';
      c.textAlign = 'center';
      c.fillText(`${p.hp} / 100`, 0, -11);
      c.fillStyle = '#4e5d61';
      c.fillRect(-34, -4, 68, 7);
      c.fillStyle = p.hp <= 30 ? '#ff8878' : palette.accent;
      c.fillRect(-34, -4, (68 * p.hp) / 100, 7);
      if (p.poisonTime > 0) {
        c.fillStyle = '#beec87';
        c.font = 'bold 12px Arial';
        c.fillText(`ЯД · ${Math.ceil(p.poisonTime)}с`, 0, -31);
      }
      c.restore();
      for (const a of game.projectiles) {
        c.save();
        c.translate(a.x, a.y);
        c.rotate(Math.atan2(a.vy, a.vx));
        c.strokeStyle = '#f0e4bf';
        c.lineWidth = 2;
        c.beginPath();
        c.moveTo(-18, 0);
        c.lineTo(7, 0);
        c.stroke();
        poly(
          c,
          [
            [9, 0],
            [2, -4],
            [2, 4],
          ],
          '#f0e4bf',
        );
        c.restore();
      }
      for (const e of game.effects) {
        c.strokeStyle = e.color;
        c.lineWidth = 2;
        for (let i = 0; i < 8; i++) {
          const a = (i * Math.PI) / 4,
            r = (0.4 - e.t) * 100;
          c.beginPath();
          c.moveTo(e.x + Math.cos(a) * r, e.y + Math.sin(a) * r);
          c.lineTo(e.x + Math.cos(a) * (r + 7), e.y + Math.sin(a) * (r + 7));
          c.stroke();
        }
      }
      c.restore();
    }
    if (settings.particles) {
      for (let i = 0; i < 35; i++) {
        const x = (i * 137.3 + Math.sin(t * 0.3 + i) * 30 + this.w) % this.w,
          y = (i * 83 + (game.theme === 1 ? 1 : -1) * t * (8 + (i % 4)) + this.h * 100) % this.h;
        c.fillStyle = i % 3 ? palette.fog + '38' : palette.accent + '85';
        c.beginPath();
        c.arc(x, y, i % 3 === 0 ? 1.8 : 1, 0, 7);
        c.fill();
      }
    }
  }
}
