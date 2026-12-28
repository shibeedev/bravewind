/** Small deterministic helpers. The map is built from these, so server and browser get the same one. */
export const clamp = (v: number, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const smooth = (t: number) => {
  const k = clamp(t);
  return k * k * (3 - 2 * k);
};

/** A repeatable pseudo-random value in [0, 1) for up to three coordinates. */
export const hash = (a: number, b = 0, c = 0) => {
  const h = Math.sin(a * 127.1 + b * 311.7 + c * 74.7) * 43758.5453;
  return h - Math.floor(h);
};

export const noise2 = (x: number, y: number, seed = 0) => {
  const i = Math.floor(x);
  const j = Math.floor(y);
  const u = smooth(x - i);
  const v = smooth(y - j);
  return lerp(
    lerp(hash(i, j, seed), hash(i + 1, j, seed), u),
    lerp(hash(i, j + 1, seed), hash(i + 1, j + 1, seed), u),
    v,
  );
};

export const distance = (ax: number, az: number, bx: number, bz: number) => Math.hypot(ax - bx, az - bz);

/** Signed smallest difference between two angles. */
export const angleBetween = (a: number, b: number) => Math.atan2(Math.sin(a - b), Math.cos(a - b));
