import * as pc from 'playcanvas';
import { hash, type ClassId, type GunId, type HeavyId, type ItemId, type Worn } from '@arena/shared';
import { glowing, matte } from './materials.ts';
import type { GunModel } from './models.ts';
import { MeshBuilder, Voxels, hex, shade, type Rgb, type Vec } from './mesh.ts';
import { boulder, dagger, falconBody, falconWing, greatsword, trap, warhammer } from './shapes.ts';

/** Edge of one cube on weapons and gear. */
const FINE = 0.045;
/** Edge of a cube on the big weapons, which have to be known from above. */
const COARSE = 0.05;

const wood = (x: number, y: number, z: number) => shade(hex('#7a4c2a'), 0.85 + (((x * 7 + y * 13 + z * 5) % 10) / 10) * 0.3);

/** A longbow standing on its grip, its string towards the archer. */
function bow() {
  const v = new Voxels(4, 33, 11);
  for (let y = 0; y < 33; y++) {
    const t = Math.abs(y - 16) / 16;
    const z = Math.round(8.5 - 7 * t * t);
    const thick = t > 0.85 ? 1 : 2;
    v.fill(1, y, z, 3, y + 1, z + thick, t < 0.16 ? hex('#3b2117') : t > 0.92 ? hex('#d9c98f') : wood);
    v.set(1, y, 1, hex('#e8e0c8'));
  }
  return v;
}

/** A gnarled staff with a crystal between two prongs. */
function staff() {
  const v = new Voxels(9, 42, 9);
  v.fill(3, 0, 3, 5, 34, 5, (x, y, z) => (y % 9 < 1 ? hex('#c8a45a') : wood(x, y, z)));
  for (let y = 32; y < 41; y++) {
    const out = y < 36 ? y - 32 : 40 - y > 1 ? 3 : 2;
    v.fill(3 - out, y, 3, 5 - out, y + 1, 5, wood);
    v.fill(3 + out, y, 3, 5 + out, y + 1, 5, wood);
  }
  return v;
}
const crystal = () =>
  new Voxels(5, 8, 5).fill(0, 0, 0, 5, 8, 5, (x, y, z) =>
    Math.abs(x - 2) + Math.abs(z - 2) + Math.abs(y - 3.5) * 0.6 < 2.7 ? shade(hex('#7fe0ff'), 0.8 + ((x + y + z) % 3) * 0.2) : undefined,
  );

const hide = (x: number, y: number, z: number) => shade(hex('#8a5327'), 0.86 + hash(x, y, z) * 0.26);
/** A broad belt with a buckle, worn over the coat. */
const belt = () =>
  new Voxels(9, 3, 7).fill(0, 0, 0, 9, 3, 7, (x, y, z) => {
    const [side, front] = [x === 0 || x === 8, z === 0 || z === 6];
    if (side === front) return undefined;
    return z === 6 && x > 2 && x < 6 ? hex('#e0bb5a') : shade(hex('#3a2214'), 1 + y * 0.15);
  });
/** Two rounded layers with a light seam. */
const leatherShoulder = () =>
  new Voxels(5, 4, 5).fill(0, 0, 0, 5, 4, 5, (x, y, z) => {
    const r = Math.hypot(x - 2, z - 2);
    if (r > [2.9, 2.5, 2.1, 1.2][y]) return undefined;
    return y === 0 ? hex('#d9b06a') : hide(x, y, z);
  });

/** Runes that glow on a dark plate, for the Runed Coat. */
const rune = (n: number) =>
  new Voxels(5, 7, 2).fill(0, 0, 0, 5, 7, 2, (x, y, z) => {
    if (z === 0) return x > 0 && x < 4 && y > 0 && y < 6 ? hex('#16283f') : undefined;
    const lines = [x === 2 || (y > 3 && Math.abs(x - 2) === y - 4) || (y === 1 && x !== 2 && x > 0 && x < 4), x === 1 || (y === 3 && x < 4) || (x === 3 && y > 2)];
    return lines[n] && x > 0 && x < 4 && y < 6 && y > 0 ? hex('#58c4ff') : undefined;
  });

/** A cone of cubes for the thorns. */
const thorn = () =>
  new Voxels(5, 9, 5).fill(0, 0, 0, 5, 9, 5, (x, y, z) => (Math.hypot(x - 2, z - 2) < 2.4 - y * 0.28 ? shade(hex('#2fd0b8'), 0.6 + y * 0.07) : undefined));

const fang = () => new Voxels(3, 7, 3).fill(0, 0, 0, 3, 7, 3, (x, y, z) => (Math.abs(x - 1) + Math.abs(z - 1) < 2.2 - y * 0.32 ? shade(hex('#f0e6c8'), 0.75 + y * 0.05) : undefined));

const CLOAK = { rows: 6, height: 0.19, cells: 10 };
/** A long pleated cloak, made of strips so it can wave. */
function cloakStrip(row: number) {
  const out = new MeshBuilder();
  const { rows, height: h, cells } = CLOAK;
  const wide = (r: number) => 0.17 + r * 0.022;
  const fold = (i: number) => (i % 2 ? 0.028 : -0.012);
  for (let i = 0; i < cells; i++) {
    for (let j = 0; j < 3; j++) {
      const at = (c: number, r: number): Vec => [-wide(row + r / 3) + (2 * wide(row + r / 3) * c) / cells, (-h * r) / 3, fold(c)];
      const hem = row === rows - 1 && j === 2;
      const tone = (i % 2 ? 1.12 : 0.74) * (0.88 + hash(i, j, row) * 0.24);
      const color = shade(hex(hem ? '#d8c27a' : '#3f8f6a'), tone);
      const side = i % 2 ? 0.3 : -0.3;
      out.quad(at(i + 1, j), at(i + 1, j + 1), at(i, j + 1), at(i, j), [side, 0.4, -0.86], color);
      out.quad(at(i, j), at(i, j + 1), at(i + 1, j + 1), at(i + 1, j), [side, 0.25, 0.92], shade(color, 0.6));
    }
  }
  return out;
}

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

/** Models of weapons and worn items, shared by everybody who carries one. */
export class GearShop {
  readonly plain: pc.StandardMaterial;
  readonly bright: pc.StandardMaterial;
  /** Forged Steel: the weapon turns to polished metal. */
  readonly steel: pc.StandardMaterial;
  readonly crystal: pc.StandardMaterial;
  readonly meshes: Record<'bow' | 'staff' | 'dagger' | 'crystal' | 'belt' | 'shoulder' | 'thorn' | 'fang' | 'runeA' | 'runeB' | 'falcon' | 'wing' | 'boulder' | 'trap', pc.Mesh>;
  readonly heavy: Record<HeavyId, pc.Mesh>;
  readonly cloak: pc.Mesh[];
  readonly charms: Partial<Record<ItemId, pc.Mesh>>;
  readonly guns: Record<GunId, GunModel>;

  constructor(device: pc.GraphicsDevice, guns: Record<GunId, GunModel>) {
    this.guns = guns;
    this.plain = matte();
    this.plain.update();
    this.bright = matte();
    this.bright.emissive = new pc.Color(1, 1, 1);
    this.bright.emissiveVertexColor = true;
    this.bright.emissiveIntensity = 0.9;
    this.bright.cull = pc.CULLFACE_NONE;
    this.bright.update();
    this.steel = matte();
    this.steel.diffuseVertexColor = false;
    this.steel.diffuse = new pc.Color(0.75, 0.84, 0.95);
    this.steel.emissive = new pc.Color(0.5, 0.72, 1);
    this.steel.emissiveIntensity = 0.9;
    this.steel.update();
    this.crystal = glowing('#5fd4ff', 2.2);
    this.meshes = {
      bow: bow().build(device, FINE, 2, 8.5, 16.5),
      staff: staff().build(device, FINE, 4, 4, 17),
      crystal: crystal().build(device, FINE, 2.5, 2.5, 4),
      belt: belt().build(device, FINE, 4.5, 3.5, 1.5),
      shoulder: leatherShoulder().build(device, FINE, 2.5, 2.5, 1.5),
      thorn: thorn().build(device, FINE, 2.5, 2.5, 0),
      fang: fang().build(device, FINE, 1.5, 1.5, 0),
      dagger: dagger().build(device, 0.037, 3, 1.5, 3),
      runeA: rune(0).build(device, FINE, 2.5, 0, 3.5),
      runeB: rune(1).build(device, FINE, 2.5, 0, 3.5),
      falcon: falconBody().build(device, 0.062, 2.5, 7.5, 3),
      wing: falconWing().build(device, 0.062, 0, 4, 0.5),
      boulder: boulder().build(device, 0.105, 8.5, 8.5, 8.5),
      trap: trap().build(device, 0.062, 9.5, 9.5, 0),
    };
    this.heavy = { greatsword: greatsword().build(device, COARSE, 6.5, 2.5, 6), warhammer: warhammer().build(device, COARSE, 10.5, 6.5, 9) };
    this.cloak = Array.from({ length: CLOAK.rows }, (_, row) => cloakStrip(row).build(device));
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
  bones: Record<string, pc.Entity>;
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
    for (const e of this.parts) e.destroy();
    this.parts = [];
    this.cloak = [];
    this.charm = [];
    for (const id of worn) if (id) this.put(id);
    return true;
  }

  private put(id: ItemId) {
    const { meshes, plain, bright, cloak, charms } = this.shop;
    const { bones, root, hand } = this.carrier;
    if (id === 'houndFang') {
      if (this.cls === 'assassin') {
        for (const hold of [hand, this.carrier.other!]) this.parts.push(part(hold, meshes.fang, plain, [0.06, 0.12, 0], [0, 0, -65], 0.9), part(hold, meshes.fang, plain, [-0.06, 0.12, 0], [0, 0, 65], 0.9));
        return;
      }
      const spots: [Vec, Vec][] = this.cls === 'warrior'
        ? [[[0.1, 0.22, 0], [0, 0, -70]], [[-0.1, 0.22, 0], [0, 0, 70]], [[0.08, 0.36, 0], [0, 0, -50]], [[-0.08, 0.36, 0], [0, 0, 50]]]
        : [[[0, 0.5, 0.1], [60, 0, 0]], [[0, -0.5, 0.1], [120, 0, 0]], [[0.1, 0.62, 0], [0, 0, -40]], [[-0.1, 0.62, 0], [0, 0, 40]]];
      for (const [at, turn] of spots) this.parts.push(part(hand, meshes.fang, plain, at, turn, 1.15));
    }
    if (id === 'leatherCoat') {
      this.parts.push(part(bones.pelvis, meshes.belt, plain, [0, 0.14, 0]));
      this.parts.push(part(bones.upperarm_L, meshes.shoulder, plain, [0, 0, 0]), part(bones.upperarm_R, meshes.shoulder, plain, [0, 0, 0]));
    }
    if (id === 'runedCoat') {
      for (const side of [-1, 1]) {
        const arm = side < 0 ? bones.upperarm_R : bones.upperarm_L;
        this.parts.push(part(arm, side < 0 ? meshes.runeA : meshes.runeB, bright, [0.075 * side, -0.02, 0], [0, 90 * side, 0], 1.25));
      }
      this.parts.push(part(bones.chest, meshes.runeA, bright, [0, 0.1, 0.14], [0, 0, 0], 1.3), part(bones.chest, meshes.runeB, bright, [0, 0.1, -0.15], [0, 180, 0], 1.9));
    }
    if (id === 'thornMail') {
      for (const side of [-1, 1]) {
        const arm = side < 0 ? bones.upperarm_R : bones.upperarm_L;
        this.parts.push(part(arm, meshes.thorn, bright, [0.02 * side, 0.03, 0], [0, 0, -28 * side], 0.95));
        this.parts.push(part(arm, meshes.thorn, bright, [0.09 * side, -0.02, 0], [0, 0, -62 * side], 0.75));
      }
      for (let i = 0; i < 3; i++) this.parts.push(part(bones.chest, meshes.thorn, bright, [0, 0.24 - i * 0.16, -0.14], [-62, 0, 0], 0.95 - i * 0.12));
    }
    if (id === 'windCloak') {
      let parent = bones.chest;
      cloak.forEach((mesh, row) => {
        const strip = part(parent, mesh, plain, row ? [0, -CLOAK.height, 0] : [0, 0.22, -0.15]);
        this.cloak.push(strip);
        parent = strip;
      });
      this.parts.push(this.cloak[0]);
    }
    const paper = charms[id];
    if (paper) {
      for (let i = 0; i < 3; i++) this.charm.push(part(root, paper, bright, [0, 1, 0], [0, 0, 0], 1.25));
      this.parts.push(...this.charm);
    }
  }

  /** Gives every piece another material, made from its own, or its own back. */
  repaint(other: ((own: pc.Material) => pc.Material) | null) {
    for (const e of [...this.parts, ...this.cloak.slice(1)]) {
      for (const part of e.render!.meshInstances) {
        const own = this.own.get(part) ?? part.material!;
        this.own.set(part, own);
        part.material = other ? other(own) : own;
      }
    }
  }

  tick(time: number, speed: number) {
    // The run lifts the cloak at the shoulders, its weight bends it down again.
    const lift = 6 + Math.min(speed, 7) * 8;
    const droop = -lift * 0.13;
    this.cloak.forEach((strip, i) => strip.setLocalEulerAngles((i ? droop : lift) + Math.sin(time * 6 - i * 1.1) * (1.2 + speed * 1.1), 0, Math.sin(time * 3.1 - i * 0.6) * 1.5));
    this.charm.forEach((e, i) => {
      const a = time * 1.7 + (i * Math.PI * 2) / 3;
      e.setLocalPosition(Math.sin(a) * 0.72, 1.15 + Math.sin(time * 2.3 + i * 2) * 0.12, Math.cos(a) * 0.72);
      e.setLocalEulerAngles(0, (a * 180) / Math.PI, 0);
    });
  }
}
