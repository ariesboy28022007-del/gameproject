// One set of movement numbers for every player body, so solo and online feel identical.
// Collision resolution still lives in each engine (solo: engine.js, online: net/arena.js).
export const PHYSICS = Object.freeze({
  width: 26,
  height: 48,
  crouchHeight: 28,
  runSpeed: 285, // px/s
  crouchSpeed: 132,
  groundAccel: 16, // how fast velocity chases the wanted speed (1/s)
  iceAccel: 2.2,
  airAccel: 9,
  jumpVelocity: -740, // px/s, negative is up
  gravity: 1500, // px/s²
  maxFallSpeed: 1050,
  coyoteTime: 0.1, // can still jump this long after leaving a ledge
  jumpBufferTime: 0.12, // a jump pressed this early before landing still counts
});

export const bodyHeight = crouching => (crouching ? PHYSICS.crouchHeight : PHYSICS.height);
export const walkSpeed = crouching => (crouching ? PHYSICS.crouchSpeed : PHYSICS.runSpeed);

/** Moves `vx` toward `dir * speed` (dir is -1, 0 or 1). */
export const accelerate = (vx, dir, speed, accel, dt) =>
  vx + (dir * speed - vx) * Math.min(1, dt * accel);

export const applyGravity = (vy, dt) => Math.min(PHYSICS.maxFallSpeed, vy + PHYSICS.gravity * dt);

/** Refreshes coyote/buffer timers; `pressed` is true only on the frame jump is pressed. */
export function updateJumpTimers(body, pressed, dt) {
  body.coyote = body.ground ? PHYSICS.coyoteTime : Math.max(0, (body.coyote || 0) - dt);
  body.buffer = pressed ? PHYSICS.jumpBufferTime : Math.max(0, (body.buffer || 0) - dt);
}

/** Starts a jump if the timers allow it. Returns true when the body left the ground. */
export function startJump(body) {
  if (!(body.buffer > 0 && body.coyote > 0)) return false;
  body.vy = PHYSICS.jumpVelocity;
  body.ground = false;
  body.coyote = 0;
  body.buffer = 0;
  return true;
}
