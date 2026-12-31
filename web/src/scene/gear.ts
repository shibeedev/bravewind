import * as pc from 'playcanvas';
import type { ClassId, GunId, ItemId, Worn } from '@arena/shared';
import { drawn, glowing, matte, steeled } from './materials.ts';
import type { ArmId, ArmModel, Armor, ArmorId, GunModel } from './models.ts';
import { MeshBuilder, shade, type Rgb, type Vec } from './mesh.ts';
import { boulder, falconBody, falconWing, trap } from './shapes.ts';

/** A paper charm with a stroke of ink. */
function paper(color: Rgb) {
  const out = new MeshBuilder();
  const face = (z: number, n: Vec, flip: boolean) => {
    for (let i = 0; i < 4; i++) {
      for (let j = 0; j < 7; j++) {
        const ink = (i === 1 || i === 2) && j % 2 === 1;
        const [x0, x1, y0, y1] = [(i - 2) * 0.045, (i - 1) * 0.045, (j - 3.5) * 0.045, (j - 2.5) * 0.045];
        const c = ink ? shade(color, 0.3) : color;
        if (flip) out.quad([x1, y0, z], [x0, y0, z], [x0, y1, z], [x1, y1, z], n, c);
        else out.quad([x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z], n, c);
      }
    }
  };
  face(0.01, [0, 0.4, 0.9], false);
  face(-0.01, [0, 0.4, -0.9], true);
  return out;
}

const CHARM_COLOR: Partial<Record<ItemId, Rgb>> = {
  bloodCharm: [255, 62, 52],
  swiftCharm: [255, 214, 60],
  vigorCharm: [96, 232, 88],
  piercingCharm: [186, 104, 255],
  frenzyCharm: [255, 140, 38],
};

/** Where the fangs of a Hound Fang are tied to each weapon: a point inside the weapon, the turn and the size. */
const FANGS: Record<ClassId, [Vec, Vec, number][]> = {
  warrior: [
    [[0, 0.21, 0], [0, 0, -80], 0.78], [[0, 0.32, 0], [180, 0, -100], 0.78],
    [[0, 0.43, 0], [0, 0, -80], 0.78], [[0, 0.54, 0], [180, 0, -100], 0.78],
  ],
  archer: [
    [[0, 0.3, -0.005], [90, -21, -90], 0.85], [[0, 0.48, -0.135], [90, -42, -90], 0.78],
    [[0, -0.3, -0.005], [90, -21, 90], 0.85], [[0, -0.48, -0.135], [90, -42, 90], 0.78],
  ],
  mage: [
    [[-0.012, 0.4, -0.005], [180, 0, -100], 0.82], [[-0.008, 0.48, 0.003], [-60, 9, -85], 0.82], [[0.006, 0.56, 0.002], [60, -9, -85], 0.82],
    [[0.012, -0.54, 0], [180, 0, 80], 0.82], [[0.01, -0.44, -0.012], [0, 0, 100], 0.82],
  ],
  assassin: [[[-0.02, 0.12, 0], [180, 0, -115], 0.8], [[-0.04, 0.22, 0], [180, 0, -115], 0.7]],
};

/** Models of weapons and worn items, shared by everybody who carries one. */
export class GearShop {
  readonly plain: pc.StandardMaterial;
  /** The same light as on the characters. */
  readonly body: pc.Material;
  readonly bright: pc.StandardMaterial;
  /** Forged Steel: the weapon turns to polished metal. */
  readonly steel: pc.StandardMaterial;
  readonly crystal: pc.StandardMaterial;
  readonly meshes: Record<'falcon' | 'wing' | 'boulder' | 'trap', pc.Mesh>;
  readonly charms: Partial<Record<ItemId, pc.Mesh>>;
  readonly guns: Record<GunId, GunModel>;
  readonly arms: Record<ArmId, ArmModel>;

  constructor(device: pc.GraphicsDevice, guns: Record<GunId, GunModel>, arms: Record<ArmId, ArmModel>, body: pc.Material) {
    this.body = body;
    this.guns = guns;
    this.arms = arms;
    this.plain = matte();
    this.plain.update();
    this.bright = matte();
    this.bright.emissive = new pc.Color(1, 1, 1);
    this.bright.emissiveVertexColor = true;
    this.bright.emissiveIntensity = 0.9;
    this.bright.cull = pc.CULLFACE_NONE;
    this.bright.update();
    this.steel = steeled(device, drawn(matte()));
    this.steel.emissive = new pc.Color(0.5, 0.72, 1);
    this.steel.emissiveIntensity = 0.16;
    this.steel.update();
    this.crystal = glowing('#ffffff', 2.2);
    this.crystal.emissiveVertexColor = true;
    this.crystal.vertexColorGamma = true;
    this.crystal.update();
    this.meshes = {
      falcon: falconBody().build(device, 0.062, 2.5, 7.5, 3),
      wing: falconWing().build(device, 0.062, 0, 4, 0.5),
      boulder: boulder().build(device, 0.105, 8.5, 8.5, 8.5),
      trap: trap().build(device, 0.062, 9.5, 9.5, 0),
    };
    this.charms = Object.fromEntries(Object.entries(CHARM_COLOR).map(([id, c]) => [id, paper(c!).build(device)]));
  }
}

const part = (parent: pc.Entity, mesh: pc.Mesh, material: pc.Material, at: Vec = [0, 0, 0], turn: Vec = [0, 0, 0], scale = 1) => {
  const e = new pc.Entity();
  e.addComponent('render', { meshInstances: [new pc.MeshInstance(mesh, material)], castShadows: true, receiveShadows: true });
  e.setLocalPosition(...at);
  e.setLocalEulerAngles(...turn);
  e.setLocalScale(scale, scale, scale);
  parent.addChild(e);
  return e;
};

export interface Carrier {
  armor: Armor;
  /** Puts something over the clothes that bends with the body, and with joints of its own. */
  cover: (mesh: pc.Mesh, material: pc.Material, more: pc.Entity[]) => pc.Entity;
  /** The joint a cloak hangs from, and where it rests. */
  back: pc.Entity;
  backAt: Vec;
  /** Follows the body but not its bending. */
  root: pc.Entity;
  hand: pc.Entity;
  /** The left hand of whoever carries two weapons. */
  other?: pc.Entity;
}

/** The visible gear of one character. Every item changes the silhouette or colour, so others can judge it. */
export class Gear {
  private worn: Worn = [null, null, null];
  private parts: pc.Entity[] = [];
  private readonly shop: GearShop;
  private readonly carrier: Carrier;
  private readonly cls: ClassId;
  /** The joints of the cloak, one hanging from the other. */
  private cloak: pc.Entity[] = [];
  private charm: pc.Entity[] = [];
  private readonly own = new WeakMap<pc.MeshInstance, pc.Material>();

  constructor(shop: GearShop, carrier: Carrier, cls: ClassId) {
    this.shop = shop;
    this.carrier = carrier;
    this.cls = cls;
  }

  get steel() {
    return this.worn[0] === 'forgedSteel';
  }
  get leather() {
    return this.worn[1] === 'leatherCoat';
  }
  get frenzy() {
    return this.worn[2] === 'frenzyCharm';
  }
  get sparks() {
    return this.worn[0] === 'stormCore';
  }

  /** Returns true when something changed. */
  wear(worn: Worn) {
    if (worn.every((id, i) => id === this.worn[i])) return false;
    this.worn = [...worn];
    for (const e of [...this.parts, ...this.cloak.slice(0, 1)]) e.destroy();
    this.parts = [];
    this.cloak = [];
    this.charm = [];
    for (const id of worn) if (id) this.put(id);
    return true;
  }

  private put(id: ItemId) {
    const { arms, body, bright, charms } = this.shop;
    const { armor, cover, root, hand } = this.carrier;
    if (id === 'houndFang') {
      const hands = this.cls === 'assassin' ? [hand, this.carrier.other!] : [hand];
      for (const hold of hands) for (const [at, turn, size] of FANGS[this.cls]) this.parts.push(part(hold, arms.fang.mesh, body, at, turn, size));
    }
    if (id === 'windCloak') this.hang();
    const worn = armor.pieces[id as ArmorId];
    if (worn?.solid) this.parts.push(cover(worn.solid, body, this.cloak));
    if (worn?.glow) this.parts.push(cover(worn.glow, bright, this.cloak));
    const paper = charms[id];
    if (paper) {
      for (let i = 0; i < 3; i++) this.charm.push(part(root, paper, bright, [0, 1, 0], [0, 0, 0], 1.25));
      this.parts.push(...this.charm);
    }
  }

  private hang() {
    const { armor, back, backAt } = this.carrier;
    let [above, from] = [back, backAt];
    for (const at of armor.cloak) {
      const joint = new pc.Entity();
      joint.setLocalPosition(at[0] - from[0], at[1] - from[1], at[2] - from[2]);
      above.addChild(joint);
      this.cloak.push(joint);
      [above, from] = [joint, at];
    }
  }

  /** Gives every piece another material, made from its own, or its own back. */
  repaint(other: ((own: pc.Material) => pc.Material) | null) {
    for (const e of this.parts) {
      for (const part of e.render!.meshInstances) {
        const own = this.own.get(part) ?? part.material!;
        this.own.set(part, own);
        part.material = other ? other(own) : own;
      }
    }
  }

  tick(time: number, speed: number) {
    // The run lifts the cloak at the shoulders, its weight bends it down again. The hem waves the most.
    const lift = 6 + Math.min(speed, 7) * 8;
    const droop = -lift * 0.13;
    this.cloak.forEach((joint, i) => joint.setLocalEulerAngles((i ? droop : lift) + Math.sin(time * 7.5 - i) * (1.2 + speed * 1.1) * (0.4 + 0.25 * i), 0, Math.sin(time * 3.1 - i * 0.6) * 1.5));
    this.charm.forEach((e, i) => {
      const a = time * 1.7 + (i * Math.PI * 2) / 3;
      e.setLocalPosition(Math.sin(a) * 0.72, 1.15 + Math.sin(time * 2.3 + i * 2) * 0.12, Math.cos(a) * 0.72);
      e.setLocalEulerAngles(0, (a * 180) / Math.PI, 0);
    });
  }
}
