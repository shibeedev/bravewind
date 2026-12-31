import { lerp, smooth, type Point } from '@arena/shared';
import type { Effects } from './effects.ts';
import type { Vec } from './mesh.ts';
import { light, random as R, veil, type Tint } from './particles.ts';

const NOTHING: Tint = [0, 0, 0, 0];

/** Life Drain: red life runs along a sagging thread from the prey to the caster. */
export function drain(fx: Effects, prey: Point, caster: Point) {
  fx.run(0.29, (t, dt) => {
    const f = Math.min(1, t / 0.05, (0.29 - t) / 0.05);
    const at = (k: number): Vec => [lerp(prey.x, caster.x, k), 1.1 + Math.sin(k * Math.PI) * 0.35 + Math.sin(k * 14 - fx.time * 16) * 0.07, lerp(prey.z, caster.z, k)];
    for (let i = 0; i < 12; i++) {
      const [a, b] = [at(i / 12), at((i + 1) / 12)];
      const beat = 0.6 + 0.4 * Math.sin((i / 12) * 18 - fx.time * 22);
      fx.line(fx.hot, a, b, 0.045, 0.045, light(1, 0.35, 0.45, 0.5 * f * beat), light(1, 0.35, 0.45, 0.5 * f * beat));
      fx.line(fx.glow, a, b, 0.34, 0.34, light(1, 0.06, 0.2, 0.7 * f), light(1, 0.06, 0.2, 0.7 * f), 'sides');
    }
    fx.billboard(fx.glow, prey.x, 1.1, prey.z, 1.1, light(1, 0.1, 0.25, 0.5 * f));
    if (R() < dt * 45) {
      const p = at(R(0, 0.3));
      fx.cube('red', ...p, (caster.x - prey.x) * 1.6, R(0.2, 1), (caster.z - prey.z) * 1.6, R(0.06, 0.12), 0.5);
    }
  });
}

/** Withering Curse: the ground turns violet and a rotten wind falls in. */
export function curse(fx: Effects, x: number, z: number, r: number) {
  fx.shake(0.2, x, z);
  fx.lamp(x, 1.3, z, [0.65, 0.25, 1], 4, r * 3, 0.7);
  fx.burst('violet', 60, x, 0.5, z, r * 1.7, 2, [0.06, 0.14], [0.5, 1.2], r * 0.4);
  fx.burst('ash', 16, x, 0.4, z, r * 0.9, 1.6, [0.14, 0.26], [0.7, 1.4], r * 0.4);
  fx.scorch(x, z, 40, r * 0.6, [0.08, 0.18]);
  fx.run(0.9, (t) => {
    const f = 1 - t / 0.9;
    for (const k of [0.45, 0.72, 1]) fx.circle(fx.glow, x, z, r * k * (0.6 + 0.4 * smooth(t / 0.2)), 0.16, light(0.6, 0.15, 1, f), light(0.45, 0.05, 0.9, 0.4 * f));
    // Five points of a star, drawn from one to the next but one.
    const point = (i: number): Vec => [x + Math.sin(i * 2.513 + t) * r * 0.95, 0.12, z + Math.cos(i * 2.513 + t) * r * 0.95];
    for (let i = 0; i < 5; i++) fx.line(fx.glow, point(i), point(i + 1), 0.13, 0.13, light(0.75, 0.3, 1, f), light(0.75, 0.3, 1, f));
    fx.flat(fx.glow, x, 0.1, z, r * 1.5, light(0.4, 0.05, 0.9, 0.5 * f));
  });
}

/** Earthsplitter: the ground tears open from one end to the other. */
export function crack(fx: Effects, x: number, z: number, a: number, long: number) {
  const [dx, dz] = [Math.sin(a), Math.cos(a)];
  const parts = Math.max(2, Math.round(long / 0.7));
  const bends = Array.from({ length: parts + 1 }, (_, i) => (i === 0 || i === parts ? 0 : R(-0.32, 0.32)));
  const at = (i: number, side = 0): Vec => {
    const d = (i / parts) * long;
    return [x + dx * d + dz * (bends[i] + side), 0.1, z + dz * d - dx * (bends[i] + side)];
  };
  fx.shake(0.65, x + dx * long * 0.4, z + dz * long * 0.4);
  let done = 0;
  fx.run(1.5, (t) => {
    const reached = Math.min(parts, Math.floor((t / 0.22) * parts));
    for (; done < reached; done++) {
      const [px, , pz] = at(done + 1);
      fx.burst('dirt', 16, px, 0.2, pz, 3, 5.5, [0.08, 0.2], [0.5, 1.1], 0.6);
      fx.burst('stone', 9, px, 0.2, pz, 3.2, 5, [0.1, 0.26], [0.6, 1.3], 0.7);
      fx.burst('ember', 4, px, 0.2, pz, 2, 4, [0.05, 0.1], [0.4, 0.9], 0.3);
      fx.scorch(px, pz, 12, 0.7, [0.1, 0.24]);
      if (done % 4 === 1) fx.lamp(px, 0.9, pz, [1, 0.5, 0.2], 4, 6, 0.6);
    }
    const f = Math.min(1, (1.5 - t) / 0.7);
    for (let i = 0; i < reached; i++) {
      const wide = (k: number) => 0.42 * Math.sin(Math.PI * Math.min(1, 0.15 + (k / parts) * 0.8)) + 0.06;
      const [w0, w1] = [wide(i), wide(i + 1)];
      fx.mist.quad(at(i, -w0), at(i, w0), at(i + 1, w1), at(i + 1, -w1), veil(0.05, 0.02, 0.01, f));
      fx.glow.quad(at(i, -w0 * 0.55), at(i, w0 * 0.55), at(i + 1, w1 * 0.55), at(i + 1, -w1 * 0.55), light(1, 0.42, 0.1, f), light(1, 0.42, 0.1, f), light(1, 0.42, 0.1, f), light(1, 0.42, 0.1, f));
      fx.line(fx.glow, at(i), at(i + 1), 1.2, 1.2, light(1, 0.45, 0.12, 0.35 * f), light(1, 0.45, 0.12, 0.35 * f), 'sides');
    }
  });
}

/** One rock of the Meteor Shower on its way down. Its blast is an event of its own. */
export function meteor(fx: Effects, x: number, z: number, lasts: number) {
  const from: Vec = [x - 4.2, 13, z - 3];
  fx.run(lasts, (t, dt) => {
    const k = (t / lasts) ** 1.4;
    const [px, py, pz] = [lerp(from[0], x, k), lerp(from[1], 0.5, k), lerp(from[2], z, k)];
    const back = (d: number): Vec => [lerp(px, from[0], d), lerp(py, from[1], d), lerp(pz, from[2], d)];
    for (const [size, off] of [[0.66, 0], [0.5, 0.24], [0.42, -0.26]]) fx.cube('ash', px + off, py + off * 0.4, pz - off * 0.6, 0, 0, 0, size, 0.03);
    fx.billboard(fx.hot, px, py, pz, 0.42, light(1, 0.6, 0.22, 0.8));
    fx.line(fx.hot, [px, py, pz], back(0.12), 0.24, 0.02, light(1, 0.65, 0.25, 0.6), NOTHING);
    fx.line(fx.glow, [px, py, pz], back(0.24), 1, 0.3, light(1, 0.4, 0.1, 0.9), NOTHING, 'sides');
    for (let n = dt * 70; n > 0; n--) if (R() < n) fx.cube(R() < 0.5 ? 'flame' : 'flameBright', px + R(-0.2, 0.2), py, pz + R(-0.2, 0.2), R(-0.5, 0.5), 1, R(-0.5, 0.5), R(0.1, 0.24), R(0.2, 0.5));
    const q = t / lasts;
    fx.circle(fx.glow, x, z, 2, 0.1, light(1, 0.35, 0.12, 0.35 + 0.4 * q), light(1, 0.35, 0.12, 0.15));
    fx.circle(fx.glow, x, z, 2 * q, 2 * q, light(1, 0.3, 0.1, 0.24), light(1, 0.3, 0.1, 0.05));
  });
}

/** Gravity Well: a dark hole that everything spirals into. */
export function well(fx: Effects, x: number, z: number, r: number, lasts: number) {
  let lampIn = 0;
  fx.run(lasts, (t, dt) => {
    const f = Math.min(1, t / 0.25, (lasts - t) / 0.12);
    const near = 0.5 + 0.5 * (t / lasts);
    fx.flat(fx.mist, x, 0.13, z, 2 + near, veil(0.03, 0, 0.08, 0.85 * f));
    fx.billboard(fx.mist, x, 0.9, z, 0.75 + near * 0.35, veil(0.02, 0, 0.05, f));
    fx.billboard(fx.glow, x, 0.9, z, 1.9 + near * 0.6, light(0.42, 0.2, 1, 0.55 * f));
    fx.circle(fx.hot, x, z, 0.98 + near * 0.3, 0.05, light(0.75, 0.55, 1, 0.5 * f), NOTHING, 0.9);
    for (let i = 0; i < 4; i++) {
      const k = 1 - ((t * 0.9 + i / 4) % 1);
      fx.circle(fx.glow, x, z, r * k, 0.35 * k + 0.05, light(0.45, 0.2, 1, 0.65 * f * (1 - k * 0.6)), NOTHING);
    }
    for (let arm = 0; arm < 3; arm++) {
      for (let i = 0; i < 9; i++) {
        const spot = (n: number): Vec => {
          const d = r * (1 - n / 10) ** 1.3;
          const a = arm * 2.094 + n * 0.42 - t * 5;
          return [x + Math.sin(a) * d, 0.14 + n * 0.05, z + Math.cos(a) * d];
        };
        fx.line(fx.glow, spot(i), spot(i + 1), 0.24, 0.24, light(0.6, 0.35, 1, 0.09 * i * f), light(0.6, 0.35, 1, 0.09 * (i + 1) * f), 'sides');
      }
    }
    for (let n = dt * 80; n > 0; n--) {
      if (R() >= n) continue;
      const a = R(6.28);
      const d = r * R(0.5, 1);
      const [sx, sz] = [Math.sin(a), Math.cos(a)];
      fx.cube(R() < 0.6 ? 'violet' : 'dust', x + sx * d, R(0.15, 0.9), z + sz * d, -sx * d * 2.2 + sz * 2, 0.6, -sz * d * 2.2 - sx * 2, R(0.05, 0.13), 0.6);
    }
    lampIn -= dt;
    if (lampIn > 0) return;
    lampIn = 0.15;
    fx.lamp(x, 1.2, z, [0.5, 0.3, 1], 3.4 * f, 8, 0.24);
  });
}
/** What the well swallowed comes back out. */
export function wellBlast(fx: Effects, x: number, z: number, r: number) {
  fx.shake(0.6, x, z);
  fx.lamp(x, 1.6, z, [0.6, 0.4, 1], 6, r * 3.4, 0.6);
  fx.burst('violet', 130, x, 0.8, z, r * 2.7, 2, [0.06, 0.17], [0.35, 1], 0.3);
  fx.burst('white', 40, x, 0.8, z, r * 2.3, 1, [0.05, 0.12], [0.15, 0.4], 0.2);
  fx.burst('stone', 24, x, 0.3, z, r * 1.6, 4, [0.08, 0.2], [0.6, 1.2], 0.6);
  fx.scorch(x, z, 70, r * 0.6, [0.1, 0.22]);
  fx.run(0.5, (t) => {
    const f = 1 - t / 0.5;
    fx.circle(fx.glow, x, z, r * smooth(t / 0.28), 0.8 * f + 0.1, light(0.6, 0.35, 1, f), NOTHING);
    fx.billboard(fx.hot, x, 0.9, z, 1.6 * f, light(0.7, 0.55, 1, 0.35 * f));
    fx.flat(fx.glow, x, 0.12, z, r * 1.6, light(0.5, 0.25, 1, 0.7 * f * f));
  });
}

/** The stones of a shield fly off. */
export function stones(fx: Effects, x: number, z: number, r: number) {
  fx.shake(0.25, x, z);
  fx.burst('stone', 60, x, 0.9, z, r * 2.6, 1.4, [0.1, 0.24], [0.4, 0.9], 0.6);
  fx.dust(x, z, 20);
  fx.run(0.3, (t) => fx.circle(fx.glow, x, z, r * smooth(t / 0.24), 0.4, light(1, 0.85, 0.6, 0.6 * (1 - t / 0.3)), NOTHING));
}

/** The Warhammer comes down. */
export function hammer(fx: Effects, x: number, z: number, r: number) {
  fx.shake(0.34, x, z);
  fx.lamp(x, 0.8, z, [1, 0.8, 0.5], 3, 5, 0.25);
  fx.burst('dirt', 34, x, 0.15, z, 4, 3.6, [0.07, 0.18], [0.4, 0.9], 0.5);
  fx.burst('stone', 14, x, 0.2, z, 3.6, 4, [0.08, 0.2], [0.5, 1.1], 0.4);
  fx.burst('spark', 16, x, 0.3, z, 5, 2, [0.03, 0.07], [0.15, 0.35]);
  fx.scorch(x, z, 16, r * 0.5, [0.08, 0.2]);
  fx.run(0.28, (t) => fx.circle(fx.glow, x, z, r * smooth(t / 0.2), 0.45 * (1 - t / 0.28) + 0.06, light(1, 0.85, 0.55, 0.85 * (1 - t / 0.28)), NOTHING));
}

/** Fire that covers a piece of ground for a while. */
export function groundFire(fx: Effects, x: number, z: number, r: number, lasts: number) {
  const spots = Array.from({ length: Math.round(3 + r * 2.2) }, (_, i) => {
    const a = i * 2.4;
    const d = r * 0.82 * Math.sqrt((i + 0.5) / (3 + r * 2.2));
    return { x: x + Math.sin(a) * d, z: z + Math.cos(a) * d };
  });
  for (const s of spots) fx.fire(s.x, s.z, lasts, 0.62);
  fx.scorch(x, z, 26 * r, r * 0.8, [0.1, 0.22]);
  fx.run(lasts, (t) => fx.circle(fx.glow, x, z, r, 0.3, light(1, 0.45, 0.12, 0.45 * Math.min(1, (lasts - t) / 0.6)), NOTHING));
}

/** Iron jaws snap shut. */
export function snap(fx: Effects, x: number, z: number) {
  fx.shake(0.22, x, z);
  fx.burst('spark', 26, x, 0.4, z, 4.5, 2.4, [0.03, 0.07], [0.15, 0.4]);
  fx.burst('dirt', 12, x, 0.1, z, 2.4, 2.4, [0.06, 0.14], [0.4, 0.8], 0.4);
  fx.run(0.5, (t) => {
    const lift = Math.min(1, t / 0.07) * 1.25;
    const f = Math.min(1, (0.5 - t) / 0.2);
    for (let i = 0; i < 9; i++) {
      const along = (i - 4) / 4;
      for (const side of [-1, 1]) {
        const foot: Vec = [x + along * 0.52, 0.06, z + side * 0.56 * Math.sqrt(1 - along * along * 0.8)];
        const tip: Vec = [foot[0], 0.1 + Math.sin(lift) * 0.5, z + side * Math.cos(lift) * 0.5];
        fx.line(fx.mist, foot, tip, 0.055, 0.01, veil(0.8, 0.84, 0.88, f), veil(0.95, 0.97, 1, f));
      }
    }
  });
}

/** Whoever vanishes leaves only this behind. */
export function vanish(fx: Effects, x: number, z: number) {
  fx.burst('violet', 22, x, 0.9, z, 2.2, 0.8, [0.05, 0.11], [0.3, 0.7], 0.4);
  fx.burst('smoke', 20, x, 0.8, z, 1.8, 0.5, [0.16, 0.3], [0.5, 1.1], 0.5);
  fx.run(0.35, (t) => fx.billboard(fx.glow, x, 1, z, 1.3 - t * 2, light(0.55, 0.25, 1, 0.6 * (1 - t / 0.35))));
}

/** A cry one can see: rings that run away from the mouth. */
export function cry(fx: Effects, at: Point) {
  fx.burst('ember', 26, at.x, 1.2, at.z, 4, 1.6, [0.05, 0.12], [0.3, 0.7], 0.4);
  fx.run(0.6, (t) => {
    for (const late of [0, 0.12, 0.24]) {
      const q = (t - late) / 0.36;
      if (q > 0 && q < 1) fx.circle(fx.glow, at.x, at.z, 0.5 + q * 2.4, 0.28, light(1, 0.55, 0.15, 0.8 * (1 - q)), NOTHING, 0.9);
    }
  });
}

/** Three or five steel blades in a ring around their owner. Drawn anew every frame. */
export function blades(fx: Effects, x: number, z: number, count: number, time: number) {
  for (let i = 0; i < count; i++) {
    const a = time * 8.5 + (i / count) * 6.2832;
    const y = 0.95 + Math.sin(time * 5 + i * 1.7) * 0.12;
    const at = (turn: number, r = 1.72): Vec => [x + Math.sin(a + turn) * r, y, z + Math.cos(a + turn) * r];
    const [dark, bright] = [veil(0.62, 0.7, 0.8, 1), veil(0.95, 0.98, 1, 1)];
    fx.line(fx.mist, at(-0.22), at(-0.08), 0.05, 0.05, veil(0.36, 0.18, 0.1, 1), veil(0.36, 0.18, 0.1, 1));
    fx.line(fx.mist, at(-0.1), at(-0.06), 0.16, 0.16, veil(0.9, 0.66, 0.25, 1), veil(0.9, 0.66, 0.25, 1));
    fx.line(fx.mist, at(-0.06), at(0.14), 0.1, 0.1, dark, bright);
    fx.line(fx.mist, at(0.14), at(0.3), 0.1, 0, bright, bright);
    for (let k = 0; k < 6; k++) {
      const [s, e] = [0.1 - k * 0.14, -0.04 - k * 0.14];
      const [f, g] = [0.75 * (1 - k / 6), 0.75 * (1 - (k + 1) / 6)];
      fx.glow.quad(at(s, 1.45), at(s, 1.95), at(e, 1.95), at(e, 1.45), light(0.25, 0.6, 1, f * 0.3), light(0.55, 0.85, 1, f), light(0.55, 0.85, 1, g), light(0.25, 0.6, 1, g * 0.3));
    }
  }
  fx.circle(fx.glow, x, z, 2.2, 0.08, light(0.4, 0.7, 1, 0.3), NOTHING);
}
