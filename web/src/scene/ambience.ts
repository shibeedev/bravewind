import { HOUSES, MAP, POND, distance, hash, outward, pondDistance, smooth } from '@arena/shared';
import type { Effects } from './effects.ts';
import type { Vec } from './mesh.ts';
import { light, random as R, veil, type Tint } from './particles.ts';
import type { Stage } from './stage.ts';
import { chimneyOf } from './props.ts';
import { FIRE } from './world.ts';

/** Birds and fog live in a window around the camera, so a few are enough for the whole map. */
const WINDOW = 28;
const wrap = (v: number, middle: number) => middle + ((((v - middle + WINDOW) % (WINDOW * 2)) + WINDOW * 2) % (WINDOW * 2)) - WINDOW;

/** Small things that make the village alive: fire, lamps, chimney smoke, birds, fog and ripples. */
export class Ambience {
  private readonly stage: Stage;
  private readonly fx: Effects;
  private readonly birds = Array.from({ length: 5 }, () => ({ x: R(-20, 20), z: R(-12, 8), y: R(5, 7), a: R(6.28), speed: R(2.2, 3.2), t: R(9) }));
  private readonly fogs = Array.from({ length: 14 }, () => ({ x: R(-WINDOW, WINDOW), z: R(-WINDOW, WINDOW), size: R(3, 6), y: R(0.5, 1.5), speed: R(0.15, 0.4) }));
  private readonly lamps = MAP.props.filter((p) => p.kind === 'lamp');
  private readonly chimneys = MAP.props.filter((p) => p.kind === 'house').map((p, i) => {
    const { x, y, z } = chimneyOf(HOUSES[p.variant]);
    return { y, ...outward(MAP.buildings[i], x, z) };
  });

  constructor(stage: Stage, fx: Effects) {
    this.stage = stage;
    this.fx = fx;
    fx.fire(FIRE.x, FIRE.z, Infinity, 1.1);
  }

  tick(dt: number) {
    const { fx, stage } = this;
    const { x: cx, z: cz } = stage.center;
    const near = (p: { x: number; z: number }) => distance(p.x, p.z, cx, cz) < WINDOW;
    for (const p of this.lamps) if (near(p)) fx.billboard(fx.glow, p.x + 0.3, 2.62, p.z, 0.75, light(1, 0.66, 0.28, 0.4));
    for (const c of this.chimneys) {
      if (near(c) && R() < dt * 4) fx.cube('smoke', c.x + R(-0.1, 0.1), c.y, c.z, R(-0.1, 0.25), R(0.5, 0.9), R(-0.1, 0.1), R(0.2, 0.34), R(2, 3.4));
    }
    this.fly(dt, cx, cz);
    for (const f of this.fogs) {
      f.x += f.speed * dt;
      const [x, z] = [wrap(f.x, cx), wrap(f.z, cz)];
      // Only towards the edges of the picture: the fight in the middle stays clear.
      const edge = smooth((Math.max(Math.abs(x - cx) / 18, Math.abs(z - cz) / 12) - 0.5) * 2);
      fx.billboard(fx.mist, x, f.y, z, f.size, veil(0.74, 0.8, 0.74, 0.11 * edge * smooth((WINDOW - Math.abs(x - cx)) / 6)));
    }
    if (distance(POND.x, POND.z, cx, cz) < WINDOW + 8) this.ripple();
  }

  private fly(dt: number, cx: number, cz: number) {
    const color: Tint = veil(0.5, 0.53, 0.5, 0.8);
    for (const b of this.birds) {
      b.t += dt;
      b.a += Math.sin(b.t * 0.35) * dt * 0.4;
      b.x += Math.cos(b.a) * b.speed * dt;
      b.z += Math.sin(b.a) * b.speed * dt;
      const [x, z] = [wrap(b.x, cx), wrap(b.z, cz)];
      const flap = Math.sin(b.t * 11) * 0.32;
      const [c, s] = [Math.cos(b.a), Math.sin(b.a)];
      for (const side of [1, -1]) {
        const wing = (back: number): Vec => [x - s * side * 0.2 - c * back, b.y + flap, z + c * side * 0.2 - s * back];
        this.fx.mist.quad([x + c * 0.1, b.y, z + s * 0.1], [x - c * 0.1, b.y, z - s * 0.1], wing(0.19), wing(0.12), color);
      }
    }
  }

  private ripple() {
    const beat = this.stage.time * 0.28;
    for (let i = 0; i < 7; i++) {
      const age = beat + hash(i, 3);
      const [turn, q] = [Math.floor(age), age % 1];
      const x = POND.x + (hash(i, 1, turn) - 0.5) * POND.rx * 1.6;
      const z = POND.z + (hash(i, 2, turn) - 0.5) * POND.rz * 1.6;
      if (pondDistance(x, z) > 0.8) continue;
      const c = veil(0.6, 0.75, 0.75, 0.28 * (1 - q));
      this.fx.circle(this.fx.mist, x, z, 0.17 + q * 0.7, 0.05, c, c, -0.27, 14);
    }
  }
}

