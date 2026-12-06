import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeBindings, toggleBinding, movementInput, LABELS } from '../src/controls.js';
test('default WASD and individually switched arrows drive the same actions', () => {
  let b = normalizeBindings();
  assert.ok(movementInput({ KeyW: true }, b).jump);
  b = toggleBinding(b, 'jump');
  assert.equal(LABELS[b.jump], '↑');
  assert.ok(movementInput({ ArrowUp: true }, b).jump);
  assert.equal(movementInput({ KeyW: true }, b).jump, false);
  assert.ok(movementInput({ KeyA: true }, b).left);
  for (const action of ['left', 'right', 'crouch']) b = toggleBinding(b, action);
  assert.deepEqual(
    movementInput({ ArrowUp: true, ArrowLeft: true, ArrowRight: true, ArrowDown: true }, b),
    { jump: true, left: true, crouch: true, right: true, use: false },
  );
  assert.deepEqual(normalizeBindings(JSON.parse(JSON.stringify(b))), b);
  assert.equal(toggleBinding(b, 'jump').jump, 'KeyW');
});
test('invalid or missing saved bindings recover to safe defaults', () => {
  assert.deepEqual(normalizeBindings({ jump: 'KeyQ', left: null }), normalizeBindings());
});

test('E/H interaction binding survives persistence and opens chests', async () => {
  const { Game } = await import('../src/engine.js');
  let b = normalizeBindings();
  assert.equal(b.use, 'KeyE');
  b = toggleBinding(b, 'use');
  assert.equal(LABELS[b.use], 'H');
  b = normalizeBindings(JSON.parse(JSON.stringify(b)));
  const g = new Game();
  g.player.x = 550;
  g.step(1 / 120, movementInput({ KeyE: true }, b));
  assert.equal(g.player.sword, false);
  g.step(1 / 120, movementInput({ KeyH: true }, b));
  assert.equal(g.player.sword, true);
  assert.equal(toggleBinding(b, 'use').use, 'KeyE');
});
