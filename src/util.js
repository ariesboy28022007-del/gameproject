// Small geometry helpers shared by the solo engine and the online arena.
export const overlap = (a, b) =>
  a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
export const clamp = (n, min, max) => Math.max(min, Math.min(max, n));
