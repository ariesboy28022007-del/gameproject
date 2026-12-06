import test from 'node:test';
import assert from 'node:assert/strict';
import { Arena } from '../src/net/arena.js';
import { Predictor } from '../src/net/predict.js';

const members = [
  { id: 'a', name: 'A' },
  { id: 'b', name: 'B' },
];

/** Plays a scripted input stream through a delayed "network" and checks the prediction. */
function simulate({ script, delay, reconcileEvery = 3, ticks = 300, map = 0 }) {
  const g = new Arena(members, () => 0.3, map);
  const predictor = new Predictor();
  const inFlight = []; // [deliverAtTick, input]
  let worst = 0;
  let snapped = 0;
  for (let t = 0; t < ticks; t++) {
    const entry = predictor.tick(script(t), g.platforms);
    inFlight.push([t + delay, entry]);
    while (inFlight.length && inFlight[0][0] <= t) g.input('a', inFlight.shift()[1]);
    g.step();
    if (t % reconcileEvery === 0) {
      const before = predictor.position();
      predictor.reconcile({ ...g.snapshot().players[0] }, g.platforms);
      const after = predictor.position();
      if (before) {
        worst = Math.max(worst, Math.hypot(after.x - before.x, after.y - before.y));
        if (predictor.offset.x === 0 && predictor.offset.y === 0 && worst > 160) snapped++;
      }
    }
  }
  return { worst, predictor, game: g, snapped };
}

const walkAndJump = t => ({
  left: false,
  right: t > 5 && t < 140,
  crouch: t > 200 && t < 230,
  jump: t % 50 === 20,
  use: false,
  attack: false,
  slot: 1,
  aim: null,
});

test('prediction matches the server exactly when nothing interferes', () => {
  for (const delay of [0, 3, 12, 25]) {
    const { worst, predictor, game } = simulate({ script: walkAndJump, delay });
    assert.ok(worst < 0.01, `delay ${delay} ticks: prediction drifted by ${worst}`);
    assert.ok(Math.abs(predictor.state.x - game.players[0].x) < 80); // server only lags behind
  }
});

test('the local player moves at once, before the server has heard anything', () => {
  const g = new Arena(members, () => 0.3);
  const predictor = new Predictor();
  predictor.reconcile({ ...g.snapshot().players[0] }, g.platforms);
  const x0 = predictor.position().x;
  for (let i = 0; i < 6; i++)
    predictor.tick({ right: true, left: false, jump: false, crouch: false }, g.platforms);
  assert.ok(predictor.position().x > x0 + 5); // 0.1 s of walking with zero network delay
  assert.equal(g.players[0].x, x0); // the server has not moved
});

test('small corrections glide away, large ones teleport', () => {
  const g = new Arena(members, () => 0.3);
  const predictor = new Predictor();
  const server = { ...g.snapshot().players[0] };
  predictor.reconcile(server, g.platforms);
  const shown = predictor.position();
  predictor.reconcile({ ...server, x: server.x - 40 }, g.platforms); // pushed 40 px
  assert.ok(Math.abs(predictor.position().x - shown.x) < 0.001); // still drawn where it was
  for (let i = 0; i < 60; i++) predictor.glide(1 / 60);
  assert.ok(Math.abs(predictor.position().x - (server.x - 40)) < 1); // settled on the server spot
  predictor.reconcile({ ...server, x: server.x + 900 }, g.platforms); // far away
  assert.equal(predictor.position().x, server.x + 900); // snapped
});

test('the server never queues more than a handful of inputs', () => {
  const g = new Arena(members, () => 0.3);
  for (let seq = 1; seq <= 50; seq++) g.input('a', { seq, right: true });
  assert.ok(g.players[0].queue.length <= 6);
  g.step();
  assert.equal(g.players[0].ack, 45); // oldest inputs were skipped, the newest are kept
  assert.ok(!('queue' in g.snapshot().players[0])); // never sent to clients
});

test('a dead player is not predicted', () => {
  const predictor = new Predictor();
  predictor.reconcile({ alive: false }, []);
  assert.equal(predictor.position(), null);
});

test('prediction also matches the server on the icy map', () => {
  const g = new Arena(members, () => 0.3, 1);
  const ice = g.platforms.find(p => p.ice);
  Object.assign(g.players[0], { x: ice.x + 10, y: ice.y - 48 });
  const predictor = new Predictor();
  predictor.reconcile({ ...g.snapshot().players[0] }, g.platforms);
  let worst = 0;
  for (let t = 0; t < 120; t++) {
    const entry = predictor.tick(
      { right: t < 30, left: t >= 30 && t < 60, jump: t === 80 },
      g.platforms,
    );
    g.input('a', entry);
    g.step();
    if (t % 3 === 0) {
      const before = predictor.position();
      predictor.reconcile({ ...g.snapshot().players[0] }, g.platforms);
      worst = Math.max(worst, Math.abs(predictor.position().x - before.x));
    }
  }
  assert.ok(worst < 0.01, 'drift ' + worst);
});
