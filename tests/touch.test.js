import test from 'node:test';
import assert from 'node:assert/strict';
import { TouchState, touchKeys, prefersTouch, TOUCH_BUTTONS } from '../src/touch.js';
import { normalizeBindings, toggleBinding, movementInput } from '../src/controls.js';

test('touch state tracks each finger separately', () => {
  const state = new TouchState();
  state.press(1, 'right');
  state.press(2, 'jump');
  assert.deepEqual([...state.held()].sort(), ['jump', 'right']);
  state.release(1);
  assert.deepEqual([...state.held()], ['jump']);
  assert.equal(state.release(99), false);
  state.press(3, 'nonsense'); // unknown buttons are ignored
  state.clear();
  assert.equal(state.held().size, 0);
});

test('two fingers on the same button keep it held until both lift', () => {
  const state = new TouchState();
  state.press(1, 'left');
  state.press(2, 'left');
  state.release(1);
  assert.ok(state.held().has('left'));
  state.release(2);
  assert.ok(!state.held().has('left'));
});

test('touch buttons follow the key bindings and feed movementInput', () => {
  let bindings = normalizeBindings();
  assert.deepEqual(touchKeys(new Set(['left', 'jump', 'attack']), bindings), {
    KeyA: true,
    KeyW: true,
    KeyJ: true,
  });
  bindings = toggleBinding(bindings, 'left'); // A -> ArrowLeft
  const keys = touchKeys(new Set(['left', 'crouch']), bindings);
  assert.deepEqual(movementInput(keys, bindings), {
    jump: false,
    left: true,
    crouch: true,
    right: false,
    use: false,
  });
});

test('every touch button is either an action binding or the attack button', () => {
  const bindings = normalizeBindings();
  for (const action of Object.keys(TOUCH_BUTTONS))
    assert.ok(action === 'attack' || action in bindings, action);
});

test('touch mode is detected from a coarse pointer or the ?touch flag', () => {
  const win = (coarse, search = '') => ({
    matchMedia: () => ({ matches: coarse }),
    location: { search },
  });
  assert.equal(prefersTouch(win(true)), true);
  assert.equal(prefersTouch(win(false)), false);
  assert.equal(prefersTouch(win(false, '?touch')), true);
  assert.equal(prefersTouch({ location: { search: '' } }), false);
});
