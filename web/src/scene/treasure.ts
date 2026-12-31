import * as pc from 'playcanvas';
import { ITEMS, gunOf, hash, heavyOf, type FoundSkillId, type ItemId, type LootRef, type Point, type UltimateId } from '@arena/shared';
import type { Effects } from './effects.ts';
import type { GearShop } from './gear.ts';
import type { ArmorId, HeroModel } from './models.ts';
import { Voxels, hex, shade } from './mesh.ts';
import { light, type Tint } from './particles.ts';

const CUBE = 0.06;

/** The colour of each skill, on its book and in the interface. */
export const SKILL_COLOR: Record<FoundSkillId | UltimateId, string> = {
  fireBomb: '#ff8a2c', lightning: '#9dffb4', frostBeam: '#46d0ff', poisonRing: '#43e04a', groundSlam: '#d9a866', blink: '#ffe08a',
  stoneShield: '#c3bba6', mend: '#7dff9a', smokeScreen: '#a9adb8', grapplingHook: '#d8cba4', callHound: '#3fe0c4', walkingBomb: '#c8a0d8',
  lifeDrain: '#ff5a86', witheringCurse: '#a86bff', rollingBoulder: '#c9a77a', bearTrap: '#c7ced6', whirlingBlades: '#a9d4ff', warCry: '#ffa23d',
  skyfall: '#ffd34d', thunderstorm: '#b7a4ff', berserk: '#ff4438',
  earthsplitter: '#ff9d4a', meteorShower: '#ff6a2c', gravityWell: '#7f6bff',
};
export const SLOT_COLOR = { weapon: '#ffb65c', armor: '#7fc4ff', charm: '#ff9ad0' } as const;

export const colorOf = (ref: LootRef): string => {
  if (ref.kind === 'item') return SLOT_COLOR[ITEMS[ref.id].slot];
  if (ref.kind === 'money') return '#ffd34d';
  if (ref.kind === 'chest') return '#e0a45c';
  if (ref.kind === 'crate') return '#8fd0ff';
  if (ref.kind === 'potion') return '#ff6a5e';
  return SKILL_COLOR[ref.id];
};

const tintOf = (color: string, strength: number): Tint => {
  const [r, g, b] = [1, 3, 5].map((i) => (parseInt(color.slice(i, i + 2), 16) / 255) ** 2.2);
  return light(r, g, b, strength);
};
/** The light around something on the ground. It breathes with `beat`. */
export function drawGlow(fx: Effects, ref: LootRef, { x, z }: Point, beat: number) {
  const color = colorOf(ref);
  const rare = ref.kind === 'ultimate' || ref.kind === 'money';
  fx.flat(fx.glow, x, 0.09, z, rare ? 1.5 : 1.05, tintOf(color, 0.55 + 0.12 * Math.sin(beat)));
  if (rare) fx.line(fx.glow, [x, 0.1, z], [x, 3.4, z], 0.3, 0.2, tintOf(color, 0.45), tintOf(color, 0), 'sides');
}

function book(color: string, thick: number) {
  const v = new Voxels(9, thick + 2, 11);
  const cover = hex(color);
  v.fill(0, 0, 0, 9, thick + 2, 11, (x, y, z) => {
    if (y === 0 || y === thick + 1 || x === 0) return x === 8 || z === 0 || z === 10 ? shade(cover, 0.6) : shade(cover, 0.8 + hash(x, y, z) * 0.15);
    return x === 8 || z === 0 || z === 10 ? undefined : hex('#efe4c4');
  });
  for (const [x, z] of [[4, 4], [4, 5], [4, 6], [3, 5], [5, 5]]) v.set(x, thick + 1, z, hex('#fff6d8'));
  return v;
}

function sack() {
  return new Voxels(11, 13, 11).fill(0, 0, 0, 11, 13, 11, (x, y, z) => {
    const r = Math.hypot(x - 5, z - 5);
    const wide = y < 8 ? 4.9 - Math.abs(y - 3) * 0.35 : y === 8 ? 2 : 3.2 - (y - 9) * 0.2;
    if (r > wide || (y > 9 && r < 1.5)) return undefined;
    if (y === 8) return hex('#e0bb5a');
    const coin = z > 6 && Math.abs(x - 5) + Math.abs(y - 4) < 3;
    return coin ? hex('#ffd34d') : shade(hex('#a5713a'), 0.75 + hash(x, y, z) * 0.35);
  });
}

/** `wood` and `iron` tell the chest of a fallen player from one that stood in a house. */
function chest(wood: string, iron: string) {
  return new Voxels(15, 10, 10).fill(0, 0, 0, 15, 10, 10, (x, y, z) => {
    if (y > 7 && (z === 0 || z === 9)) return undefined;
    if (x > 5 && x < 9 && y > 3 && y < 7 && z === 9) return hex('#ffd34d');
    const band = x === 0 || x === 14 || x === 3 || x === 11 || y === 5;
    return band ? shade(hex(iron), 0.85 + hash(x, y, z) * 0.3) : shade(hex(wood), 0.75 + hash(x, y >> 1, z) * 0.35);
  });
}

/** A round flask of red with a cork. */
const flask = () =>
  new Voxels(9, 13, 9).fill(0, 0, 0, 9, 13, 9, (x, y, z) => {
    const r = Math.hypot(x - 4, z - 4);
    if (r > (y < 8 ? 4.3 - Math.abs(y - 3.5) * 0.55 : y < 11 ? 1.5 : 1.9)) return undefined;
    if (y > 10) return hex('#9c6b3c');
    if (y > 6) return hex('#cfe6ea');
    return x < 3 && y > 3 ? hex('#ffb3a6') : shade(hex('#f0392f'), 0.85 + y * 0.05);
  });

/** What lies on the ground: gear, books of skills, purses and chests. */
export class TreasureShop {
  private readonly device: pc.GraphicsDevice;
  private readonly gear: GearShop;
  /** The armor and the sword on the ground are those of the man. */
  private readonly man: HeroModel;
  private readonly made = new Map<string, pc.Mesh>();

  constructor(device: pc.GraphicsDevice, gear: GearShop, man: HeroModel) {
    this.device = device;
    this.gear = gear;
    this.man = man;
  }

  private mesh(key: string, make: () => Voxels) {
    let m = this.made.get(key);
    if (!m) this.made.set(key, (m = make().build(this.device, CUBE)));
    return m;
  }

  /** An item lies there as the piece one would wear. */
  private item(id: ItemId): [pc.Mesh, pc.Material, number, number, number?][] {
    const { arms, charms, body, bright, steel, crystal } = this.gear;
    if (id === 'forgedSteel') return [[this.man.sword.mesh, steel, 0.9, 0]];
    if (id === 'houndFang') return [[arms.fang.mesh, body, 2, 0.04], [arms.fang.mesh, body, 1.6, 0.34]];
    const gun = gunOf([id, null, null]);
    if (gun) return [[this.gear.guns[gun].mesh, body, gun === 'ak' ? 1.7 : 2.4, gun === 'ak' ? -0.3 : -0.2]];
    const heavy = heavyOf([id, null, null]);
    if (heavy) return [[arms[heavy].mesh, body, 0.62, 0, -0.35]];
    if (id === 'stormCore') return [[arms.crystal.mesh, crystal, 1.5, 0]];
    const worn = this.man.armor.pieces[id as ArmorId];
    const [size, up] = id === 'windCloak' ? [0.8, -0.62] : [1.2, -1.35];
    if (worn) return ([[worn.solid, body], [worn.glow, bright]] as const).flatMap(([mesh, material]) => (mesh ? [[mesh, material, size, 0, up] as [pc.Mesh, pc.Material, number, number, number]] : []));
    return [[charms[id]!, bright, 2, 0]];
  }

  make(ref: LootRef): pc.Entity {
    const e = new pc.Entity();
    const add = (mesh: pc.Mesh, material: pc.Material, scale = 1, x = 0, y = 0) => {
      const part = new pc.Entity();
      part.addComponent('render', { meshInstances: [new pc.MeshInstance(mesh, material)], castShadows: true, receiveShadows: true });
      part.setLocalScale(scale, scale, scale);
      part.setLocalPosition(x, y, 0);
      e.addChild(part);
    };
    if (ref.kind === 'item') for (const part of this.item(ref.id)) add(...part);
    else if (ref.kind === 'money') add(this.mesh('sack', sack), this.gear.plain, 1.1);
    else if (ref.kind === 'chest') add(this.mesh('chest', () => chest('#8a5527', '#6b6f76')), this.gear.plain, 1.25);
    else if (ref.kind === 'crate') add(this.mesh('crate', () => chest('#3f6f8f', '#d2a24a')), this.gear.plain, 1.3);
    else if (ref.kind === 'potion') add(this.mesh('flask', flask), this.gear.plain, 1.05, 0, -0.3);
    else add(this.mesh(ref.id, () => book(SKILL_COLOR[ref.id], ref.kind === 'ultimate' ? 5 : 2)), this.gear.plain, ref.kind === 'ultimate' ? 1.15 : 0.9);
    return e;
  }
}
