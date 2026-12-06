// On-screen controls for phones and tablets. The buttons feed the same `keys` map the keyboard
// fills, so neither game loop needs a separate input path.

/** Buttons in DOM order: label, aria-label, CSS class. */
export const TOUCH_BUTTONS = {
  left: { label: '◀', title: 'Влево' },
  crouch: { label: '▼', title: 'Присесть' },
  right: { label: '▶', title: 'Вправо' },
  jump: { label: '▲', title: 'Прыжок' },
  attack: { label: '⚔', title: 'Удар / выстрел' },
  use: { label: 'Сундук', title: 'Открыть сундук' },
};

/** Which fingers hold which button. Pure data, so it can be tested without a browser. */
export class TouchState {
  #presses = new Map(); // pointerId -> action

  press(pointerId, action) {
    if (action in TOUCH_BUTTONS) this.#presses.set(pointerId, action);
  }
  release(pointerId) {
    return this.#presses.delete(pointerId);
  }
  clear() {
    this.#presses.clear();
  }
  held() {
    return new Set(this.#presses.values());
  }
}

/** Converts held buttons into key codes: attack acts as `J`, the rest follow the key bindings. */
export function touchKeys(held, bindings) {
  const keys = {};
  for (const action of held) keys[action === 'attack' ? 'KeyJ' : bindings[action]] = true;
  return keys;
}

/** True on phones/tablets (coarse pointer) or when the page is opened with `?touch`. */
export function prefersTouch(win = globalThis) {
  return (
    !!win.matchMedia?.('(pointer: coarse)').matches ||
    new URLSearchParams(win.location?.search).has('touch')
  );
}

/**
 * Builds the button overlay and returns its controls. Visibility is pure CSS: the overlay shows
 * while `body` has the classes `touch` and `playing`.
 * `onPress(action)` fires once per tap, so a tap shorter than one frame still registers.
 */
export function mountTouchControls({ onPress, document = globalThis.document } = {}) {
  const state = new TouchState();
  const root = document.createElement('div');
  root.className = 'touch-controls';
  root.setAttribute('aria-label', 'Кнопки управления');
  for (const [action, { label, title }] of Object.entries(TOUCH_BUTTONS)) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = `touch-button touch-${action}`;
    button.textContent = label;
    button.setAttribute('aria-label', title);
    button.addEventListener('pointerdown', e => {
      e.preventDefault();
      try {
        button.setPointerCapture(e.pointerId); // keeps the press while the thumb slides off
      } catch {}
      button.classList.add('held');
      state.press(e.pointerId, action);
      onPress?.(action);
    });
    const release = e => {
      state.release(e.pointerId);
      button.classList.remove('held');
    };
    button.addEventListener('pointerup', release);
    button.addEventListener('pointercancel', release);
    button.addEventListener('lostpointercapture', release);
    root.append(button);
  }
  root.addEventListener('contextmenu', e => e.preventDefault());
  document.body.append(root);
  return {
    root,
    keys: bindings => touchKeys(state.held(), bindings),
    releaseAll() {
      state.clear();
      for (const b of root.querySelectorAll('.held')) b.classList.remove('held');
    },
  };
}
