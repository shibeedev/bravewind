import * as pc from 'playcanvas';
import { GATES, MAP, RULES, buildingAt, distance, type LootView, type Point, type Snapshot } from '@arena/shared';
import type { Effects } from '../scene/effects.ts';
import { drawOpenGate } from '../scene/gate.ts';
import type { GearShop } from '../scene/gear.ts';
import type { Vec } from '../scene/mesh.ts';
import { light, random as R } from '../scene/particles.ts';
import { colorOf, drawGlow, type TreasureShop } from '../scene/treasure.ts';
import { clock } from '../ui/format.ts';
import { nameOf } from '../ui/hud.ts';
import type { Labels } from '../ui/labels.ts';

const NAMES_WITHIN = 7;

const homeTurn = (at: Point) => {
  const home = buildingAt(MAP, at);
  return home ? (Math.atan2(home.sin, home.cos) * 180) / Math.PI : 0;
};

/** What lies on the ground, and the exits in sight. */
export class Ground {
  private readonly things = new Map<number, { view: LootView; e: pc.Entity; turn: number }>();
  private readonly traps = new Map<number, { e: pc.Entity; mine: boolean }>();
  private exits: Snapshot['exits'] = [];
  private readonly fx: Effects;
  private readonly labels: Labels;
  private readonly shop: TreasureShop;
  private readonly gear: GearShop;
  private readonly root: pc.GraphNode;

  constructor(root: pc.GraphNode, shop: TreasureShop, gear: GearShop, fx: Effects, labels: Labels) {
    this.root = root;
    this.shop = shop;
    this.gear = gear;
    this.fx = fx;
    this.labels = labels;
  }

  update(view: Snapshot) {
    this.exits = view.exits;
    this.lay(view);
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

  private lay({ traps }: Snapshot) {
    const now = new Set(traps.map((t) => t.id));
    for (const [id, { e }] of this.traps) {
      if (now.has(id)) continue;
      e.destroy();
      this.traps.delete(id);
    }
    for (const { id, x, z, mine } of traps) {
      if (this.traps.has(id)) continue;
      const e = new pc.Entity();
      e.addComponent('render', { meshInstances: [new pc.MeshInstance(this.gear.meshes.trap, this.gear.plain)], castShadows: true, receiveShadows: true });
      e.setLocalPosition(x, 0.03, z);
      e.setLocalEulerAngles(0, R(360), 0);
      this.root.addChild(e);
      this.traps.set(id, { e, mine });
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
      drawGlow(fx, ref, view, time * 3 + id);
      if (distance(x, z, me.x, me.z) < NAMES_WITHIN) labels.pin(`loot${id}`, nameOf(ref), x, 1.35, z, 'loot', colorOf(ref));
    }
    for (const { e, mine } of this.traps.values()) {
      const { x, z } = e.getPosition();
      const [r, g, b]: Vec = mine ? [0.45, 1, 0.55] : [1, 0.25, 0.15];
      fx.circle(fx.glow, x, z, 0.78, 0.09, light(r, g, b, 0.45 + 0.15 * Math.sin(time * 3)), light(r, g, b, 0));
    }
    for (const { i, open, left } of this.exits) this.gate(GATES[i], i, open, left, time);
  }

  private gate({ x, z }: Point, i: number, open: boolean, left: number, time: number) {
    const { fx } = this;
    if (!open) {
      fx.circle(fx.glow, x, z, RULES.exitRadius, 0.12, light(0.8, 0.14, 0.08, 0.35), light(0.8, 0.14, 0.08, 0));
      this.labels.pin(`gate${i}`, 'Exit closed', x, 2.6, z, 'gate closed');
      return;
    }
    drawOpenGate(fx, { x, z }, time);
    this.labels.pin(`gate${i}`, `Exit open ${clock(left)}`, x, 2.6, z, 'gate open');
  }

  clear() {
    for (const { e } of this.things.values()) e.destroy();
    this.things.clear();
    for (const { e } of this.traps.values()) e.destroy();
    this.traps.clear();
    this.exits = [];
  }
}
