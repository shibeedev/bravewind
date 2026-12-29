import type * as pc from 'playcanvas';
import { GATES, MAP, RULES, buildingAt, distance, type LootView, type Point, type Snapshot } from '@arena/shared';
import type { Effects } from '../scene/effects.ts';
import { light, random as R, type Tint } from '../scene/particles.ts';
import { colorOf, type TreasureShop } from '../scene/treasure.ts';
import { clock } from '../ui/format.ts';
import { nameOf } from '../ui/hud.ts';
import type { Labels } from '../ui/labels.ts';

const NAMES_WITHIN = 7;

const tintOf = (color: string, strength: number): Tint => {
  const [r, g, b] = [1, 3, 5].map((i) => (parseInt(color.slice(i, i + 2), 16) / 255) ** 2.2);
  return light(r, g, b, strength);
};

const homeTurn = (at: Point) => {
  const home = buildingAt(MAP, at);
  return home ? (Math.atan2(home.sin, home.cos) * 180) / Math.PI : 0;
};

/** What lies on the ground, and the exits in sight. */
export class Ground {
  private readonly things = new Map<number, { view: LootView; e: pc.Entity; turn: number }>();
  private exits: Snapshot['exits'] = [];
  private readonly fx: Effects;
  private readonly labels: Labels;
  private readonly shop: TreasureShop;
  private readonly root: pc.GraphNode;

  constructor(root: pc.GraphNode, shop: TreasureShop, fx: Effects, labels: Labels) {
    this.root = root;
    this.shop = shop;
    this.fx = fx;
    this.labels = labels;
  }

  update(view: Snapshot) {
    this.exits = view.exits;
    const now = new Set(view.loot.map((l) => l.id));
    for (const [id, thing] of this.things) {
      if (now.has(id)) continue;
      thing.e.destroy();
      this.things.delete(id);
    }
    for (const l of view.loot) {
      if (this.things.has(l.id)) continue;
      const e = this.shop.make(l.ref);
      this.root.addChild(e);
      this.things.set(l.id, { view: l, e, turn: R(360) });
    }
  }

  /** The closest thing `me` can reach. */
  nearest(me: Point): LootView | null {
    let best: LootView | null = null;
    let d: number = RULES.pickupRadius;
    for (const { view } of this.things.values()) {
      const far = distance(view.x, view.z, me.x, me.z);
      if (far <= d) [best, d] = [view, far];
    }
    return best;
  }

  tick(dt: number, time: number, me: Point) {
    const { fx, labels } = this;
    for (const thing of this.things.values()) {
      const { view, e } = thing;
      const { id, ref, x, z } = view;
      const lies = ref.kind === 'money' || ref.kind === 'chest' || ref.kind === 'crate';
      thing.turn += lies ? 0 : dt * 70;
      e.setLocalPosition(x, lies ? 0 : 0.55 + Math.sin(time * 2.2 + id) * 0.09, z);
      // Furniture of a house stands straight in it.
      e.setLocalEulerAngles(lies ? 0 : 18, ref.kind === 'crate' ? homeTurn(view) : thing.turn, 0);
      const color = colorOf(ref);
      fx.flat(fx.glow, x, 0.09, z, ref.kind === 'ultimate' || ref.kind === 'money' ? 1.5 : 1.05, tintOf(color, 0.55 + 0.12 * Math.sin(time * 3 + id)));
      if (ref.kind === 'ultimate' || ref.kind === 'money') fx.line(fx.glow, [x, 0.1, z], [x, 3.4, z], 0.3, 0.2, tintOf(color, 0.45), tintOf(color, 0), 'sides');
      if (distance(x, z, me.x, me.z) < NAMES_WITHIN) labels.pin(`loot${id}`, nameOf(ref), x, 1.35, z, 'loot', color);
    }
    for (const { i, open, left } of this.exits) this.gate(GATES[i], i, open, left, time);
  }

  private gate({ x, z }: Point, i: number, open: boolean, left: number, time: number) {
    const { fx } = this;
    const r = RULES.exitRadius;
    if (!open) {
      fx.circle(fx.glow, x, z, r, 0.12, light(0.8, 0.14, 0.08, 0.35), light(0.8, 0.14, 0.08, 0));
      this.labels.pin(`gate${i}`, 'Exit closed', x, 2.6, z, 'gate closed');
      return;
    }
    const beat = 0.75 + 0.2 * Math.sin(time * 2.4);
    fx.circle(fx.glow, x, z, r, 0.3, light(0.45, 1, 0.55, beat), light(0.4, 1, 0.5, 0));
    fx.flat(fx.glow, x, 0.1, z, r * 1.3, light(0.35, 1, 0.45, 0.4 * beat));
    for (const [dx, w] of [[-1.2, 0.8], [0, 1.3], [1.2, 0.8]]) {
      fx.line(fx.glow, [x + dx, 0.1, z], [x + dx, 6, z], w, w * 1.2, light(0.4, 1, 0.5, 0.3 * beat), light(0.4, 1, 0.5, 0), 'sides');
    }
    if (R() < 0.35) fx.cube('green', x + R(-r, r) * 0.8, 0.1, z + R(-r, r) * 0.8, 0, R(0.8, 1.8), 0, R(0.04, 0.09), R(1, 1.8));
    this.labels.pin(`gate${i}`, `Exit open ${clock(left)}`, x, 2.6, z, 'gate open');
  }

  clear() {
    for (const { e } of this.things.values()) e.destroy();
    this.things.clear();
    this.exits = [];
  }
}
