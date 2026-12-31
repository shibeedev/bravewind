import { FLAG } from '@arena/shared';
import type { Effects } from '../scene/effects.ts';
import type { Hero } from '../scene/hero.ts';
import type { Vec } from '../scene/mesh.ts';
import { light, random as R, veil } from '../scene/particles.ts';
import { blades } from '../scene/spells.ts';

/** Storm Core: lightning crawls over the weapon. */
export function drawStorm(fx: Effects, hero: Hero) {
  for (let i = 0; i < 3; i++) {
    const [a, b] = [hero.spot(), hero.spot()];
    const from: Vec = [a.x + R(-0.07, 0.07), a.y + R(-0.07, 0.07), a.z + R(-0.07, 0.07)];
    const to: Vec = [b.x + R(-0.07, 0.07), b.y + R(-0.07, 0.07), b.z + R(-0.07, 0.07)];
    fx.line(fx.hot, from, to, 0.03, 0.03, light(0.7, 1, 1, 0.9), light(0.7, 1, 1, 0.9));
    fx.line(fx.glow, from, to, 0.34, 0.34, light(0.15, 0.8, 1, 0.8), light(0.15, 0.8, 1, 0.8), 'sides');
  }
  if (R() < 0.12) {
    const p = hero.spot();
    fx.cube('spark', p.x, p.y, p.z, R(-1.5, 1.5), R(0.5, 2), R(-1.5, 1.5), R(0.03, 0.05), R(0.15, 0.35));
  }
}

/** Shows what a unit is under: shields, fire, stuns and so on. Called every frame. */
export function drawAuras(fx: Effects, time: number, dt: number, flags: number, x: number, z: number, height: number) {
  if (!flags) return;
  const has = (flag: number) => (flags & flag) !== 0;
  if (has(FLAG.burning)) fx.burning(x, z, dt);
  if (has(FLAG.shield)) {
    for (let i = 0; i < 7; i++) {
      const a = time * 2.6 + i * 0.898;
      fx.cube('stone', x + Math.sin(a) * 0.78, height * 0.5 + Math.sin(time * 3 + i * 2) * 0.28, z + Math.cos(a) * 0.78, 0, 0, 0, 0.2, 0.03);
    }
    fx.billboard(fx.glow, x, height * 0.5, z, 1.2, light(0.9, 0.75, 0.5, 0.16));
  }
  if (has(FLAG.immortal)) {
    const pulse = 0.6 + 0.2 * Math.sin(time * 4);
    fx.circle(fx.glow, x, z, 0.72, 0.13, light(1, 0.85, 0.4, pulse), light(1, 0.75, 0.3, 0));
    if (R() < dt * 7) fx.cube('gold', x + R(-0.45, 0.45), R(0.2, 1.4), z + R(-0.45, 0.45), 0, 0.5, 0, R(0.03, 0.06), R(0.5, 0.9));
  }
  if (has(FLAG.berserk)) {
    fx.flat(fx.glow, x, 0.12, z, 1.7, light(1, 0.16, 0.1, 0.6 + 0.15 * Math.sin(time * 18)));
    fx.billboard(fx.glow, x, height * 0.55, z, 1.25, light(1, 0.15, 0.1, 0.3));
    if (R() < dt * 34) fx.cube('red', x + R(-0.4, 0.4), R(0.2, 1.4), z + R(-0.4, 0.4), 0, R(1, 2.2), 0, R(0.05, 0.1), R(0.25, 0.5));
  }
  if (has(FLAG.mending)) {
    fx.flat(fx.glow, x, 0.12, z, 1.3, light(0.3, 1, 0.45, 0.4));
    if (R() < dt * 16) fx.cube('green', x + R(-0.5, 0.5), 0.2, z + R(-0.5, 0.5), 0, R(0.8, 1.5), 0, R(0.05, 0.1), R(0.6, 1));
  }
  if (has(FLAG.slowed)) {
    fx.flat(fx.glow, x, 0.11, z, 0.95, light(0.25, 0.75, 1, 0.4));
    if (R() < dt * 9) fx.cube('cyan', x + R(-0.4, 0.4), R(0.1, 1), z + R(-0.4, 0.4), 0, -0.2, 0, R(0.04, 0.09), R(0.3, 0.7));
  }
  if (has(FLAG.stunned)) {
    for (let i = 0; i < 3; i++) {
      const a = time * 5 + i * 2.094;
      fx.billboard(fx.hot, x + Math.sin(a) * 0.42, height + 0.12, z + Math.cos(a) * 0.42, 0.13, light(1, 0.85, 0.3, 0.55));
    }
  }
  if (has(FLAG.blades)) blades(fx, x, z, has(FLAG.moreBlades) ? 5 : 3, time);
  if (has(FLAG.hasted)) {
    for (let i = 0; i < 2; i++) {
      const [a, y] = [time * 7 + i * Math.PI, height * (0.3 + 0.35 * i)];
      for (let k = 0; k < 5; k++) {
        const at = (n: number): Vec => [x + Math.sin(a - n * 0.3) * 0.62, y + n * 0.03, z + Math.cos(a - n * 0.3) * 0.62];
        const [f, g] = [0.8 * (1 - k / 5), 0.8 * (1 - (k + 1) / 5)];
        fx.line(fx.glow, at(k), at(k + 1), 0.11, 0.11, light(1, 0.55, 0.12, f), light(1, 0.55, 0.12, g), 'sides');
      }
    }
    if (R() < dt * 14) fx.cube('ember', x + R(-0.4, 0.4), R(0.2, 1.3), z + R(-0.4, 0.4), 0, R(1, 2), 0, R(0.04, 0.08), R(0.25, 0.5));
  }
  if (has(FLAG.cursed)) {
    fx.flat(fx.glow, x, 0.12, z, 1.1, light(0.5, 0.1, 1, 0.5));
    if (R() < dt * 14) fx.cube('violet', x + R(-0.4, 0.4), R(0.6, height), z + R(-0.4, 0.4), 0, -1.2, 0, R(0.05, 0.1), R(0.4, 0.8));
  }
  if (has(FLAG.rooted)) {
    for (let i = 0; i < 8; i++) {
      const a = i * 0.785 + 0.3;
      const foot: Vec = [x + Math.sin(a) * 0.5, 0.04, z + Math.cos(a) * 0.5];
      fx.line(fx.mist, foot, [x + Math.sin(a) * 0.3, 0.42, z + Math.cos(a) * 0.3], 0.07, 0.015, veil(0.5, 0.53, 0.57, 1), veil(0.88, 0.9, 0.93, 1));
    }
  }
  if (has(FLAG.vanished) && R() < dt * 16) fx.cube('violet', x + R(-0.35, 0.35), R(0.1, 1.5), z + R(-0.35, 0.35), 0, 0.5, 0, R(0.04, 0.08), R(0.3, 0.6));
  if (has(FLAG.leaving)) fx.billboard(fx.mist, x, 0.7, z, 1.1, veil(0.8, 1, 0.75, 0.16));
}
