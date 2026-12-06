import { GameAudio, ArenaAudio } from '../audio.js';
import { Renderer } from '../render.js';
import { normalizeBindings, toggleBinding, movementInput, LABELS } from '../controls.js';
import { mountTouchControls, prefersTouch } from '../touch.js';
import { WIDTH, FLOOR, ARENA_THEMES, themeIndex } from './arena.js';
import { Predictor } from './predict.js';
const $ = id => document.getElementById(id),
  canvas = $('arena'),
  ctx = canvas.getContext('2d');
let session = null,
  ws = null,
  layout = null,
  theme = 0,
  reconnectTimer = 0,
  latch = { jump: false, use: false, attack: false },
  snapshot = null,
  keys = {},
  selected = 1,
  mouse = null,
  bindings = normalizeBindings(),
  watch = 0,
  last = 0,
  scale = 1,
  camera = { x: 0, y: 3000 },
  width = innerWidth,
  height = innerHeight,
  drawn = new Map(),
  connected = false,
  lastMessage = 0,
  roundTime = -1;
const predictor = new Predictor();
// A melee swing shows and sounds at once; the server still decides whether it hits.
let swingUntil = 0,
  attackReadyAt = 0,
  attackHeld = false;
function predictSwing(me, attacking) {
  const now = performance.now();
  if (attacking && !attackHeld && me.weapon !== 3 && now >= attackReadyAt) {
    swingUntil = now + (me.weapon === 2 ? 300 : 230);
    attackReadyAt = now + (me.weapon === 2 ? 480 : 380);
    audio.play('attack', 1);
  }
  attackHeld = attacking;
}
try {
  bindings = normalizeBindings(JSON.parse(localStorage.getItem('koth-settings') || '{}').bindings);
  $('name').value = localStorage.getItem('koth-name') || '';
} catch {}
let soundSettings = {};
try {
  soundSettings = JSON.parse(localStorage.getItem('koth-settings') || '{}');
} catch {}
const audio = new GameAudio(soundSettings),
  arenaAudio = new ArenaAudio(audio);
for (const [id, key] of [
  ['volume', 'volume'],
  ['music-volume', 'musicVolume'],
]) {
  $(id).value = audio.settings[key];
  $(id).oninput = () => {
    audio.unlock();
    audio.configure({ ...audio.settings, [key]: +$(id).value });
    try {
      const s = JSON.parse(localStorage.getItem('koth-settings') || '{}');
      localStorage.setItem('koth-settings', JSON.stringify({ ...s, ...audio.settings }));
    } catch {}
  };
}
$('audio-open').onclick = () => {
  keys = {};
  audio.unlock();
  $('audio-settings').showModal();
};
$('code').value = new URLSearchParams(location.search).get('room') || '';
// Key bindings: the settings dialog flips each action between its two keys.
function updateBindingUI() {
  $('help').textContent =
    `${LABELS[bindings.left]} / ${LABELS[bindings.right]} — движение · ${LABELS[bindings.jump]} — прыжок · ${LABELS[bindings.crouch]} — присесть · ${LABELS[bindings.use]} — сундук`;
  for (const el of document.querySelectorAll('[data-bind]')) {
    el.textContent = LABELS[bindings[el.dataset.bind]] + ' ⇄';
    el.setAttribute('aria-label', `Сменить клавишу: ${LABELS[bindings[el.dataset.bind]]}`);
  }
}
for (const el of document.querySelectorAll('[data-bind]'))
  el.onclick = () => {
    bindings = toggleBinding(bindings, el.dataset.bind);
    keys = {};
    try {
      const s = JSON.parse(localStorage.getItem('koth-settings') || '{}');
      localStorage.setItem('koth-settings', JSON.stringify({ ...s, bindings }));
    } catch {}
    updateBindingUI();
  };
updateBindingUI();
// Touch devices get on-screen buttons and a bigger view; hybrids switch on at the first touch.
const touch = mountTouchControls({
  onPress: action => {
    if (action === 'jump') latch.jump = true;
    if (action === 'use') latch.use = true;
    if (action === 'attack') latch.attack = true;
  },
});
function enableTouch() {
  document.body.classList.add('touch');
  resize();
}
if (prefersTouch()) document.body.classList.add('touch');
addEventListener(
  'pointerdown',
  e => e.pointerType === 'touch' && !document.body.classList.contains('touch') && enableTouch(),
  { capture: true },
);
function error(message) {
  $('error').textContent = message;
  $('error').hidden = !message;
}
const REQUEST_TIMEOUT_MS = 4000;
async function post(path, data) {
  // Without a timeout one hung request would block `pending` and freeze all input forever.
  const r = await fetch('/api/' + path, {
    method: 'POST',
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(data),
  });
  let result;
  try {
    result = await r.json();
  } catch {
    throw Error(
      'Сетевой режим требует сервера Node.js. Запусти npm start вместо Python http.server.',
    );
  }
  if (!r.ok) throw Error(result.error || 'Ошибка сервера');
  return result;
}
// ---- Connection ---------------------------------------------------------------------------
function sendMessage(message) {
  if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(message));
}
function closeSocket() {
  clearTimeout(reconnectTimer);
  const old = ws;
  ws = null;
  old?.close();
}
/** Builds `g.platforms` from the once-per-match layout plus the summit blocks' live state. */
function applyPlatformState(g) {
  const live = new Map(g.platformState.map(b => [b.id, b]));
  g.platforms = (layout || []).map(b => (live.has(b.id) ? { ...b, ...live.get(b.id) } : b));
}
function handleMessage(message) {
  if (message.type === 'layout') {
    layout = message.platforms;
    theme = themeIndex(message.theme);
  } else if (message.type === 'state') {
    snapshot = message;
    theme = themeIndex(message.map);
    const g = snapshot.game,
      alive = g?.players.filter(p => p.alive) || [],
      me = g?.players.find(p => p.id === session.id);
    if (g) applyPlatformState(g);
    if (g?.phase === 'running') predictor.reconcile(me, g.platforms);
    else predictor.reset();
    arenaAudio.consume(g, me?.alive ? me : alive[watch % Math.max(1, alive.length)], session.id);
    lastMessage = performance.now();
    connected = true;
    $('connection').textContent = 'КОМНАТА ' + session.code;
    error('');
    updateUI();
  } else if (message.type === 'error') {
    if (message.code === 'expired') {
      reset();
      error(message.message);
    } else error(message.message);
  }
}
function openSocket() {
  clearTimeout(reconnectTimer);
  const socket = new WebSocket(
    `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`,
  );
  ws = socket;
  socket.onopen = () => socket.send(JSON.stringify({ type: 'hello', token: session.token }));
  socket.onmessage = e => ws === socket && handleMessage(JSON.parse(e.data));
  socket.onclose = () => {
    if (ws !== socket || !session) return; // closed on purpose (leave / replaced)
    connected = false;
    keys = {};
    arenaAudio.reset();
    audio.setActive(false);
    $('connection').textContent = 'ПЕРЕПОДКЛЮЧЕНИЕ…';
    error('Связь с сервером прервана. При долгом отключении игрок выбывает.');
    reconnectTimer = setTimeout(openSocket, 1000);
  };
}
async function join(create) {
  audio.unlock();
  $('join').disabled = $('create').disabled = true;
  try {
    session = await post('join', {
      create,
      code: $('code').value,
      name: $('name').value,
      map: +$('map').value,
    });
    try {
      localStorage.setItem('koth-name', $('name').value);
    } catch {}
    error('');
    $('entry').hidden = true;
    $('leave').hidden = false;
    openSocket();
  } catch (e) {
    error(e.message);
  } finally {
    $('join').disabled = $('create').disabled = false;
  }
}
$('create').onclick = () => join(true);
$('join').onclick = () => join(false);
$('ready').onclick = async () => {
  try {
    sendMessage({
      type: 'ready',
      ready: !snapshot.members.find(p => p.id === session.id)?.ready,
    });
  } catch (e) {
    error(e.message);
  }
};
$('copy').onclick = async () => {
  const url = new URL(location.href);
  url.searchParams.set('room', session.code);
  try {
    await navigator.clipboard.writeText(url.href);
    $('copy').textContent = 'Приглашение скопировано';
  } catch {
    prompt('Скопируй ссылку. Друзьям нужен сетевой адрес вместо localhost:', url.href);
  }
};
function reset() {
  arenaAudio.reset();
  audio.setActive(false);
  closeSocket();
  layout = null;
  predictor.reset();
  session = null;
  snapshot = null;
  keys = {};
  drawn.clear();
  $('entry').hidden = false;
  $('lobby').hidden = $('match').hidden = $('leave').hidden = true;
  document.body.classList.remove('playing');
  touch.releaseAll();
  $('connection').textContent = 'СЕТЕВАЯ АРЕНА · V.11.4';
}
$('leave').onclick = () => {
  sendMessage({ type: 'leave' });
  reset();
};
function updateUI() {
  const s = snapshot,
    g = s.game,
    running = g?.phase === 'running';
  if (running && g.time < roundTime) {
    predictor.reset();
    drawn.clear();
    selected = 1;
    keys = {};
  }
  roundTime = g?.time ?? -1;
  $('lobby').hidden = running;
  $('match').hidden = !running;
  document.body.classList.toggle('playing', running);
  $('room-code').textContent = 'Комната ' + s.code;
  $('lobby-map').textContent = ARENA_THEMES[themeIndex(s.map)].name.toUpperCase() + ' · КАРТА';
  if (!running) {
    const winner = g?.players.find(p => p.id === g.winner);
    $('lobby-message').textContent =
      s.countdown !== null
        ? `Начинаем через ${Math.ceil(s.countdown)}…`
        : g?.phase === 'finished'
          ? `${winner ? 'Победил ' + winner.name + '!' : 'Ничья — никто не выжил.'} Для реванша все должны нажать «Готов».`
          : 'Нужно от 2 до 10 игроков. Все должны нажать «Готов».';
    $('members').replaceChildren(
      ...s.members.map(p => {
        const li = document.createElement('li');
        li.textContent = (p.ready ? '✓ ' : '○ ') + p.name + (p.id === session.id ? ' (ты)' : '');
        li.className = p.ready ? 'is-ready' : '';
        return li;
      }),
    );
    $('ready').textContent = s.members.find(p => p.id === session.id)?.ready
      ? 'Отменить готовность'
      : 'Готов';
    return;
  }
  const me = g.players.find(p => p.id === session.id),
    alive = g.players.filter(p => p.alive);
  $('alive').textContent = `В ЖИВЫХ ${alive.length} / ${g.players.length}`;
  $('round-status').textContent =
    g.time < 12
      ? `ЛАВА ПОДНИМЕТСЯ ЧЕРЕЗ ${Math.ceil(12 - g.time)}`
      : g.lava <= 425
        ? 'ВЕРШИНА РАЗРУШАЕТСЯ'
        : 'ЛАВА ПОДНИМАЕТСЯ · ' +
          Math.floor(g.time / 60) +
          ':' +
          String(Math.floor(g.time % 60)).padStart(2, '0');
  $('spectator').hidden = !!me?.alive;
  const target = me?.alive ? me : alive[watch % Math.max(1, alive.length)];
  $('watch-name').textContent = target?.name || 'Нет выживших';
  $('weapons').hidden = !me?.alive;
  $('charge').hidden = !me?.alive || me.weapon !== 3;
  $('charge').firstElementChild.style.width = ((me?.charge || 0) / 1.2) * 100 + '%';
  for (const b of document.querySelectorAll('[data-slot]')) {
    const n = +b.dataset.slot;
    b.classList.toggle('selected', me?.weapon === n);
    b.disabled = !me?.alive || (n === 2 && !me.sword) || (n === 3 && !me.bow);
    if (n === 3) b.textContent = '3 · Лук (' + (me?.ammo || 0) + ')';
  }
}
$('prev').onclick = () => (watch = Math.max(0, watch - 1));
$('next').onclick = () => watch++;
for (const b of document.querySelectorAll('[data-slot]'))
  b.onclick = () => (selected = +b.dataset.slot);
const isControlKey = code =>
  Object.values(bindings).includes(code) || ['KeyJ', 'Digit1', 'Digit2', 'Digit3'].includes(code);
addEventListener('keydown', e => {
  if ($('audio-settings').open || snapshot?.game?.phase !== 'running') return;
  if (e.code === 'Escape') {
    $('leave').focus();
    return;
  }
  if (isControlKey(e.code)) {
    e.preventDefault();
    if (e.code === bindings.jump) latch.jump = true;
    if (e.code === bindings.use) latch.use = true;
    if (e.code === 'KeyJ') latch.attack = true;
    keys[e.code] = true;
    if (e.code.startsWith('Digit')) selected = +e.code.slice(-1);
  }
});
addEventListener('keyup', e => delete keys[e.code]);
// A touch on the arena aims at that spot and strikes, like a mouse click.
let canvasPointer = null;
canvas.addEventListener('pointerdown', e => {
  if (e.button === 0) {
    canvasPointer = e.pointerId;
    mouse = { x: e.clientX, y: e.clientY };
    keys.Mouse = true;
    latch.attack = true;
  }
});
addEventListener('pointerup', e => {
  if (e.pointerId !== canvasPointer) return;
  canvasPointer = null;
  delete keys.Mouse;
});
addEventListener('pointercancel', () => {
  canvasPointer = null;
  delete keys.Mouse;
});
addEventListener('blur', () => {
  keys = {};
  mouse = null;
  touch.releaseAll();
});
document.addEventListener('visibilitychange', () => {
  audio.setVisible(!document.hidden);
  if (document.hidden) {
    keys = {};
    touch.releaseAll();
  }
});
canvas.addEventListener('pointermove', e => (mouse = { x: e.clientX, y: e.clientY }));
canvas.addEventListener('contextmenu', e => e.preventDefault());
// One input per 60 Hz tick goes out over the WebSocket, numbered so the server can say which one
// it has used. The same tick moves the local player at once (prediction), so controls respond
// without waiting for the network. Taps shorter than a tick are latched so a quick jump or hit is
// never lost. Outside a match a slow heartbeat keeps lobby players and spectators connected.
const TICK_MS = 1000 / 60;
let tickClock = performance.now(),
  idleTicks = 0;
function inputTick() {
  const game = snapshot?.game,
    me = game?.players.find(p => p.id === session.id),
    d = drawn.get(session.id) || me;
  const held = { ...keys, ...touch.keys(bindings) };
  const move = movementInput(held, bindings);
  const input = {
    ...move,
    jump: move.jump || latch.jump,
    use: move.use || latch.use,
    attack: !!(held.KeyJ || held.Mouse) || latch.attack,
    slot: selected,
    aim:
      mouse && d
        ? Math.atan2(
            mouse.y / scale + camera.y - d.y - (me?.h || 48) * 0.4,
            mouse.x / scale + camera.x - d.x - 14,
          )
        : null,
  };
  latch = { jump: false, use: false, attack: false };
  if (game?.phase === 'running' && me?.alive) {
    predictSwing(me, input.attack);
    sendMessage({ type: 'input', input: predictor.tick(input, game.platforms) });
  } else if (++idleTicks % 10 === 0) sendMessage({ type: 'input', input });
}
setInterval(() => {
  if (!session) return (tickClock = performance.now());
  const now = performance.now();
  tickClock = Math.max(tickClock, now - 100); // after a stall do not replay seconds of ticks
  for (let n = 0; tickClock + TICK_MS <= now && n < 6; n++) {
    tickClock += TICK_MS;
    inputTick();
  }
}, 8);
function resize() {
  width = innerWidth;
  height = innerHeight;
  const dpr = Math.min(devicePixelRatio || 1, 2);
  canvas.width = width * dpr;
  canvas.height = height * dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  // Phones see a smaller slice of the arena so the characters stay readable.
  const small = document.body.classList.contains('touch') || width < 900;
  scale = small ? Math.min(width / 900, height / 520) : Math.min(width / 1350, height / 850);
}
addEventListener('resize', resize);
resize();
const characterRenderer = Renderer.forContext(ctx);
const colors = [
  '#d9f392',
  '#90dafa',
  '#f0adcd',
  '#ffc582',
  '#b9a5fa',
  '#fc9292',
  '#80ecc5',
  '#fbeb9d',
  '#86aaf5',
  '#d5b79a',
];
// Colours and weather per map, same order as ARENA_THEMES. `drift` > 0 makes the specks fall.
const LOOKS = [
  {
    sky: ['#081d26', '#285047'],
    pillar: '#112d31',
    cap: '#1b3b3b',
    block: '#3d5c51',
    iceBlock: '#3d5c51',
    summit: '#657266',
    edge: '#9bb975',
    iceEdge: '#9bb975',
    speck: '#d3f7a8',
    drift: -1,
  },
  {
    sky: ['#0d1a33', '#5f87a6'],
    pillar: '#294766',
    cap: '#3c6285',
    block: '#4a6a85',
    iceBlock: '#6fa9c7',
    summit: '#8fb0c4',
    edge: '#cfeaf2',
    iceEdge: '#effcff',
    speck: '#eaf8ff',
    drift: 1,
  },
  {
    sky: ['#1d1228', '#7a4a52'],
    pillar: '#3a2634',
    cap: '#4d3343',
    block: '#5a4552',
    iceBlock: '#5a4552',
    summit: '#7b6470',
    edge: '#da9a73',
    iceEdge: '#da9a73',
    speck: '#ffb36b',
    drift: -1.6,
  },
];
function rect(x, y, w, h, color) {
  ctx.fillStyle = color;
  ctx.fillRect(x, y, w, h);
}
function text(s, x, y, size = 14, color = '#eef7df') {
  ctx.font = `800 ${size}px Arial`;
  ctx.fillStyle = color;
  ctx.textAlign = 'center';
  ctx.fillText(s, x, y);
}
function render(now) {
  const dt = Math.min(0.05, (now - last) / 1000 || 0.016);
  last = now;
  ctx.clearRect(0, 0, width, height);
  const look = LOOKS[theme];
  const bg = ctx.createLinearGradient(0, 0, 0, height);
  bg.addColorStop(0, look.sky[0]);
  bg.addColorStop(1, look.sky[1]);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, width, height);
  // Distant pillars and floating motes give the arena its emerald ruin silhouette.
  for (let i = 0; i < 14; i++) {
    const x =
      ((((i * 197 - camera.x * 0.15 * scale) % (width + 200)) + width + 200) % (width + 200)) - 100;
    rect(x, height * 0.18 + (i % 3) * 60, 45, height, look.pillar);
    rect(x - 9, height * 0.18 + (i % 3) * 60, 63, 15, look.cap);
  }
  for (let i = 0; i < 36; i++) {
    ctx.globalAlpha = 0.2 + (i % 4) * 0.1;
    rect(
      (i * 137 + now * 0.007) % width,
      (i * 73 + now * 0.008 * look.drift + height * 100) % height,
      2,
      2,
      look.speck,
    );
  }
  ctx.globalAlpha = 1;
  const g = snapshot?.game;
  if (g) {
    const alive = g.players.filter(p => p.alive),
      me = g.players.find(p => p.id === session?.id),
      target = me?.alive ? me : alive[watch % Math.max(1, alive.length)] || me || g.players[0];
    predictor.glide(dt);
    const mine = predictor.position();
    for (const p of g.players) {
      const d = drawn.get(p.id) || { x: p.x, y: p.y };
      if (p.id === session?.id && mine) {
        d.x = mine.x; // the local player is predicted, not interpolated
        d.y = mine.y;
      } else {
        const blend = 1 - Math.exp(-dt * 22);
        d.x += (p.x - d.x) * blend;
        d.y += (p.y - d.y) * blend;
      }
      drawn.set(p.id, d);
    }
    if (target) {
      const d = drawn.get(target.id);
      camera.x +=
        (Math.max(0, Math.min(WIDTH - width / scale, d.x - width / scale / 2)) - camera.x) *
        Math.min(1, dt * 8);
      camera.y +=
        (Math.max(20, Math.min(FLOOR + 200 - height / scale, d.y - (height / scale) * 0.55)) -
          camera.y) *
        Math.min(1, dt * 8);
    }
    ctx.save();
    ctx.scale(scale, scale);
    ctx.translate(-camera.x, -camera.y);
    for (const b of g.platforms) {
      if (b.gone) {
        if (b.drop < 200) rect(b.x, b.y + b.drop, b.w, b.h, '#8a7961');
        continue;
      }
      if (b.y < camera.y - 100 || b.y > camera.y + height / scale + 100) continue;
      const wobble = b.crack ? Math.sin(now * 0.07) * 3 : 0;
      rect(
        b.x + wobble,
        b.y,
        b.w,
        b.h,
        b.crack ? '#b68655' : b.top ? look.summit : b.ice ? look.iceBlock : look.block,
      );
      rect(b.x + wobble, b.y, b.w, 6, b.crack ? '#ffbd6e' : b.ice ? look.iceEdge : look.edge);
      for (let x = b.x + 40; x < b.x + b.w; x += 80) rect(x, b.y + 9, 2, b.h - 9, '#243e38');
      if (b.crack) {
        ctx.strokeStyle = '#382c29';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(b.x + b.w * 0.5, b.y);
        ctx.lineTo(b.x + b.w * 0.35, b.y + 20);
        ctx.lineTo(b.x + b.w * 0.65, b.y + 35);
        ctx.lineTo(b.x + b.w * 0.5, b.y + b.h);
        ctx.stroke();
      }
    }
    for (const c of g.chests) {
      const age = g.time - c.born,
        remaining = c.expires - g.time;
      ctx.save();
      ctx.globalAlpha = remaining < 3 ? 0.55 + 0.45 * Math.sin(now * 0.02) ** 2 : 1;
      if (age < 0.65) {
        ctx.strokeStyle = '#d9f9a2';
        ctx.lineWidth = 3;
        ctx.globalAlpha = Math.max(0, 1 - age / 0.65);
        ctx.beginPath();
        ctx.arc(c.x + 16, c.y + 14, 18 + age * 55, 0, Math.PI * 2);
        ctx.stroke();
        ctx.globalAlpha = 1;
      }
      ctx.shadowColor = '#cff5a0';
      ctx.shadowBlur = age < 0.65 ? 18 : 5;
      rect(c.x, c.y, c.w, c.h, '#b88649');
      rect(c.x, c.y, c.w, 5, '#ebca7f');
      rect(c.x + 13, c.y + 8, 7, 12, '#ffe19b');
      if (me?.alive && Math.abs(me.x - c.x) < 70 && Math.abs(me.y - c.y) < 70)
        text(LABELS[bindings.use], c.x + 16, c.y - 12, 18);
      ctx.restore();
    }
    for (const p of g.players) {
      if (!p.alive) continue;
      const d = drawn.get(p.id);
      ctx.globalAlpha = p.immune > 0 ? 0.65 : 1;
      characterRenderer.character(
        {
          ...p,
          x: d.x,
          y: d.y,
          dir: p.face,
          inv: p.immune,
          walk: now * 0.014,
          swing: (p.id === session?.id ? now < swingUntil : p.cooldown > 0.15) ? 1 : 0,
          weapon: ['', 'fists', 'sword', 'bow'][p.weapon],
          color: colors[p.color % 10],
        },
        now / 1000,
      );
      ctx.globalAlpha = 1;
      rect(d.x - 11, d.y - 30, 50, 5, '#122122');
      rect(d.x - 11, d.y - 30, (50 * Math.max(0, p.hp)) / 100, 5, '#bbeb84');
      text(
        p.name + (p.id === session?.id ? ' ◂' : ''),
        d.x + 14,
        d.y - 40,
        13,
        colors[p.color % 10],
      );
    }
    ctx.strokeStyle = '#f8e6b0';
    ctx.lineWidth = 3;
    for (const a of g.arrows) {
      const angle = Math.atan2(a.vy, a.vx);
      ctx.beginPath();
      ctx.moveTo(a.x - Math.cos(angle) * 18, a.y - Math.sin(angle) * 18);
      ctx.lineTo(a.x, a.y);
      ctx.stroke();
    }
    const lavaTop = g.lava;
    rect(0, lavaTop, WIDTH, FLOOR + 400 - lavaTop, '#d65027');
    rect(0, lavaTop, WIDTH, 10, '#ffd481');
    for (let i = 0; i < 40; i++)
      rect(
        i * 65 + Math.sin(now * 0.002 + i) * 15,
        lavaTop + 17 + Math.sin(now * 0.004 + i) * 7,
        32,
        4,
        '#f8983d',
      );
    if (me?.alive && me.weapon === 3 && mouse) {
      const d = drawn.get(me.id),
        angle = Math.atan2(
          mouse.y / scale + camera.y - d.y - me.h * 0.4,
          mouse.x / scale + camera.x - d.x - 14,
        );
      ctx.setLineDash([4, 7]);
      ctx.strokeStyle = '#e8edb3aa';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(d.x + 14, d.y + me.h * 0.4);
      ctx.lineTo(d.x + 14 + Math.cos(angle) * 160, d.y + me.h * 0.4 + Math.sin(angle) * 160);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.restore();
  }
  if (session && connected && now - lastMessage > 3000) {
    connected = false;
    $('connection').textContent = 'ОЖИДАНИЕ СЕРВЕРА…';
    keys = {};
  }
  requestAnimationFrame(render);
}
requestAnimationFrame(render);
// Explicit test hook, enabled only for local automated verification.
if (new URLSearchParams(location.search).has('test'))
  window.__online = {
    predictor,
    get snapshot() {
      return snapshot;
    },
    drawn,
  };
