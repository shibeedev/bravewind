import * as pc from 'playcanvas';
import type { ShotKind } from '@arena/shared';
import type { Effects, Trail } from '../scene/effects.ts';
import type { GearShop } from '../scene/gear.ts';
import type { Vec } from '../scene/mesh.ts';
import { light, random as R, veil, type Tint } from '../scene/particles.ts';

const HEIGHT = 1.1;
/** Half as high as the boulder. */
const BOULDER = 0.86;

interface Flight {
  kind: ShotKind;
  x: number;
  z: number;
  dx: number;
  dz: number;
  speed: number;
  left: number;
  trail: Trail;
  /** What has a body of its own: a falcon or a boulder. */
  body: pc.Entity | null;
}
const LOOK: Record<ShotKind, { color: Vec; tint: Tint; size: number; width: number }> = {
  arrow: { color: [1, 0.95, 0.8], tint: light(1, 0.9, 0.6, 0.35), size: 0.3, width: 0.02 },
  falcon: { color: [1, 0.9, 0.62], tint: light(1, 0.85, 0.5, 0.5), size: 1, width: 0.05 },
  boulder: { color: [0.8, 0.66, 0.45], tint: light(1, 0.8, 0.5, 0.12), size: 1.4, width: 0.02 },
  orb: { color: [0.35, 0.8, 1], tint: light(0.3, 0.8, 1, 1), size: 0.75, width: 0.07 },
  fireball: { color: [1, 0.72, 0.3], tint: light(1, 0.7, 0.3, 1), size: 1.15, width: 0.14 },
  bomb: { color: [1, 0.72, 0.3], tint: light(1, 0.6, 0.2, 0.5), size: 0.5, width: 0.05 },
  bullet: { color: [1, 0.86, 0.5], tint: light(1, 0.75, 0.35, 0.5), size: 0.28, width: 0.024 },
};

/** Arrows, orbs and fireballs on their way. They fly here on their own until the server says where they end. */
export class Flights {
  private readonly all = new Map<number, Flight>();
  private readonly fx: Effects;
  private readonly root: pc.GraphNode;
  private readonly shop: GearShop;
  constructor(fx: Effects, root: pc.GraphNode, shop: GearShop) {
    this.fx = fx;
    this.root = root;
    this.shop = shop;
  }

  add(id: number, kind: ShotKind, x: number, z: number, a: number, speed: number, reach: number) {
    const [dx, dz] = [Math.sin(a), Math.cos(a)];
    // A bullet leaves at the muzzle, not in the middle of the shooter.
    const ahead = kind === 'bullet' ? 1 : 0;
    const f = { kind, x: x + dx * ahead, z: z + dz * ahead, dx, dz, speed, left: reach - ahead };
    const { color, width } = LOOK[kind];
    const trail = this.fx.trail({ at: (): Vec => [flight.x, HEIGHT, flight.z], width, color, hot: kind !== 'arrow', life: kind === 'arrow' ? 0.16 : kind === 'bullet' ? 0.07 : kind === 'boulder' ? 0.05 : 0.32 });
    const flight: Flight = { ...f, trail, body: this.bodyOf(kind, a) };
    this.all.set(id, flight);
  }

  private bodyOf(kind: ShotKind, a: number) {
    if (kind !== 'falcon' && kind !== 'boulder') return null;
    const { meshes, plain } = this.shop;
    const piece = (mesh: pc.Mesh) => {
      const e = new pc.Entity();
      e.addComponent('render', { meshInstances: [new pc.MeshInstance(mesh, plain)], castShadows: true, receiveShadows: true });
      return e;
    };
    const body = new pc.Entity();
    body.setLocalEulerAngles(0, (a * 180) / Math.PI, 0);
    if (kind === 'boulder') body.addChild(piece(meshes.boulder));
    else {
      body.addChild(piece(meshes.falcon));
      for (const side of [1, -1]) {
        const wing = piece(meshes.wing);
        wing.setLocalPosition(0.09 * side, 0.06, 0.05);
        wing.setLocalScale(side, 1, 1);
        body.addChild(wing);
      }
    }
    this.root.addChild(body);
    return body;
  }
  /** Beats the wings, or rolls the rock on by as much as it went. */
  private move({ kind, body, x, z, left }: Flight, step: number) {
    if (!body) return;
    if (kind === 'boulder') {
      const rock = body.children[0] as pc.Entity;
      body.setPosition(x, BOULDER, z);
      rock.rotateLocal((step / BOULDER) * (180 / Math.PI), 0, 0);
      if (R() < 0.7) this.fx.cube('dust', x + R(-0.5, 0.5), 0.15, z + R(-0.5, 0.5), 0, R(0.5, 1.4), 0, R(0.14, 0.32), R(0.4, 0.9));
      if (R() < 0.4) this.fx.cube('dirt', x + R(-0.5, 0.5), 0.15, z + R(-0.5, 0.5), R(-1, 1), R(2, 4), R(-1, 1), R(0.06, 0.14), R(0.4, 0.8));
      return;
    }
    // Falls from above, skims the ground and pulls up again.
    body.setPosition(x, HEIGHT - 0.1 + Math.max(0, 2.2 - left) * 0.5, z);
    const beat = Math.sin(this.fx.time * 34) * 32;
    [1, -1].forEach((side, i) => (body.children[i + 1] as pc.Entity).setLocalEulerAngles(0, 0, side * (12 + beat)));
  }

  end(id: number, x: number, z: number, hit: boolean) {
    const f = this.all.get(id);
    if (!f) return;
    f.trail.on = false;
    f.body?.destroy();
    this.all.delete(id);
    if (f.kind === 'boulder') {
      this.fx.burst('stone', 50, x, 0.8, z, 4.5, 3, [0.1, 0.28], [0.6, 1.3], 0.6);
      this.fx.dust(x, z, 24);
      this.fx.shake(0.3, x, z);
    }
    if (f.kind === 'falcon') this.fx.burst('plaster', 16, x, HEIGHT, z, 2.4, 1.4, [0.05, 0.1], [0.5, 1.1], 0.3);
    if (f.kind === 'bullet' && !hit && f.left > 0.3) this.fx.burst('spark', 5, x, HEIGHT, z, 3, 1, [0.03, 0.05], [0.1, 0.25]);
    if (!hit && f.kind === 'arrow') this.fx.burst('wood', 5, x, HEIGHT, z, 2, 1.5, [0.04, 0.08], [0.4, 0.8]);
  }

  clear() {
    for (const f of this.all.values()) {
      f.trail.on = false;
      f.body?.destroy();
    }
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
      this.move(f, step);
      // The server ends every shot. This only catches one whose ending was not seen.
      if (f.left < -1) this.end(id, f.x, f.z, true);
      const { tint, size } = LOOK[f.kind];
      fx.billboard(fx.glow, f.x, HEIGHT, f.z, size, tint);
      if (f.body) continue;
      if (f.kind === 'arrow') this.shaft(f);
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
