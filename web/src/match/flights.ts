import type { ShotKind } from '@arena/shared';
import type { Effects, Trail } from '../scene/effects.ts';
import type { Vec } from '../scene/mesh.ts';
import { light, random as R, veil, type Tint } from '../scene/particles.ts';

const HEIGHT = 1.1;

interface Flight {
  kind: ShotKind;
  x: number;
  z: number;
  dx: number;
  dz: number;
  speed: number;
  left: number;
  trail: Trail;
}
const LOOK: Record<ShotKind, { color: Vec; tint: Tint; size: number; width: number }> = {
  arrow: { color: [1, 0.95, 0.8], tint: light(1, 0.9, 0.6, 0.35), size: 0.3, width: 0.02 },
  pierce: { color: [0.6, 1, 0.75], tint: light(0.5, 1, 0.7, 0.9), size: 0.8, width: 0.07 },
  orb: { color: [0.35, 0.8, 1], tint: light(0.3, 0.8, 1, 1), size: 0.75, width: 0.07 },
  fireball: { color: [1, 0.72, 0.3], tint: light(1, 0.7, 0.3, 1), size: 1.15, width: 0.14 },
  bomb: { color: [1, 0.72, 0.3], tint: light(1, 0.6, 0.2, 0.5), size: 0.5, width: 0.05 },
  bullet: { color: [1, 0.86, 0.5], tint: light(1, 0.75, 0.35, 0.5), size: 0.28, width: 0.024 },
};

/** Arrows, orbs and fireballs on their way. They fly here on their own until the server says where they end. */
export class Flights {
  private readonly all = new Map<number, Flight>();
  private readonly fx: Effects;
  constructor(fx: Effects) {
    this.fx = fx;
  }

  add(id: number, kind: ShotKind, x: number, z: number, a: number, speed: number, reach: number) {
    const [dx, dz] = [Math.sin(a), Math.cos(a)];
    // A bullet leaves at the muzzle, not in the middle of the shooter.
    const ahead = kind === 'bullet' ? 1 : 0;
    const f = { kind, x: x + dx * ahead, z: z + dz * ahead, dx, dz, speed, left: reach - ahead };
    const { color, width } = LOOK[kind];
    const trail = this.fx.trail({ at: (): Vec => [flight.x, HEIGHT, flight.z], width, color, hot: kind !== 'arrow', life: kind === 'arrow' ? 0.16 : kind === 'bullet' ? 0.07 : 0.32 });
    const flight: Flight = { ...f, trail };
    this.all.set(id, flight);
  }

  end(id: number, x: number, z: number, hit: boolean) {
    const f = this.all.get(id);
    if (!f) return;
    f.trail.on = false;
    this.all.delete(id);
    if (f.kind === 'bullet' && !hit && f.left > 0.3) this.fx.burst('spark', 5, x, HEIGHT, z, 3, 1, [0.03, 0.05], [0.1, 0.25]);
    if (!hit && (f.kind === 'arrow' || f.kind === 'pierce')) this.fx.burst('wood', 5, x, HEIGHT, z, 2, 1.5, [0.04, 0.08], [0.4, 0.8]);
  }

  clear() {
    for (const f of this.all.values()) f.trail.on = false;
    this.all.clear();
  }

  /** A bomb thrown in a high arc. */
  lob(from: Vec, x: number, z: number, wait: number, lasts: number) {
    const { fx } = this;
    let at = from;
    fx.run(wait + lasts, (t, dt) => {
      const k = Math.max(0, (t - wait) / lasts);
      at = [from[0] + (x - from[0]) * k, from[1] * (1 - k) + 0.2 + Math.sin(k * Math.PI) * 2.6, from[2] + (z - from[2]) * k];
      if (t < wait) return;
      fx.cube('ash', ...at, 0, 0, 0, 0.3, 0.03);
      fx.billboard(fx.hot, at[0], at[1] + 0.2, at[2], 0.16, light(1, 0.7, 0.3, 0.9));
      if (R() < dt * 60) fx.cube('ember', at[0], at[1] + 0.2, at[2], R(-0.5, 0.5), 1, R(-0.5, 0.5), 0.06, 0.4);
      fx.flat(fx.mist, at[0], 0.1, at[2], 0.4, veil(0, 0, 0, 0.4));
    });
  }

  tick(dt: number) {
    const { fx } = this;
    for (const [id, f] of this.all) {
      const step = f.speed * dt;
      f.x += f.dx * step;
      f.z += f.dz * step;
      f.left -= step;
      // The server ends every shot. This only catches one whose ending was not seen.
      if (f.left < -1) this.end(id, f.x, f.z, true);
      const { tint, size } = LOOK[f.kind];
      fx.billboard(fx.glow, f.x, HEIGHT, f.z, size, tint);
      if (f.kind === 'arrow' || f.kind === 'pierce') this.shaft(f);
      else if (f.kind === 'bullet') fx.line(fx.hot, [f.x - f.dx * 0.55, HEIGHT, f.z - f.dz * 0.55], [f.x, HEIGHT, f.z], 0.012, 0.035, tint, light(1, 0.95, 0.75, 1));
      else {
        fx.billboard(fx.hot, f.x, HEIGHT, f.z, size * 0.24, tint);
        fx.flat(fx.glow, f.x, 0.1, f.z, size * 1.6, tint.map((v) => v * 0.45) as Tint);
        if (R() < 0.8) fx.cube(f.kind === 'orb' ? 'cyan' : 'yellow', f.x, HEIGHT, f.z, -f.dx * 2 + R(-0.6, 0.6), R(-0.3, 0.8), -f.dz * 2 + R(-0.6, 0.6), R(0.05, 0.12), R(0.2, 0.5));
      }
    }
  }

  private shaft(f: Flight) {
    const point = (back: number, side: number): Vec => [f.x - f.dx * back + f.dz * side, HEIGHT, f.z - f.dz * back - f.dx * side];
    const wide = (w: number, from: number, to: number, c: Tint) => this.fx.mist.quad(point(from, w), point(from, -w), point(to, -w), point(to, w), c);
    wide(0.028, 0, 0.75, veil(0.55, 0.36, 0.2, 1));
    wide(0.06, -0.16, 0, veil(0.92, 0.95, 1, 1));
    wide(0.075, 0.62, 0.82, veil(0.95, 0.9, 0.78, 1));
  }
}
