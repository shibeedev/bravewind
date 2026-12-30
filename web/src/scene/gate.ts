import { RULES, type Point } from '@arena/shared';
import type { Effects } from './effects.ts';
import { light, random as R } from './particles.ts';

/** The light over the exit that is open. */
export function drawOpenGate(fx: Effects, { x, z }: Point, time: number) {
  const r = RULES.exitRadius;
  const beat = 0.75 + 0.2 * Math.sin(time * 2.4);
  fx.circle(fx.glow, x, z, r, 0.3, light(0.45, 1, 0.55, beat), light(0.4, 1, 0.5, 0));
  fx.flat(fx.glow, x, 0.1, z, r * 1.3, light(0.35, 1, 0.45, 0.4 * beat));
  for (const [dx, w] of [[-1.2, 0.8], [0, 1.3], [1.2, 0.8]]) {
    fx.line(fx.glow, [x + dx, 0.1, z], [x + dx, 6, z], w, w * 1.2, light(0.4, 1, 0.5, 0.3 * beat), light(0.4, 1, 0.5, 0), 'sides');
  }
  if (R() < 0.35) fx.cube('green', x + R(-r, r) * 0.8, 0.1, z + R(-r, r) * 0.8, 0, R(0.8, 1.8), 0, R(0.04, 0.09), R(1, 1.8));
}
