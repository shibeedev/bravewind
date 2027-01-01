import * as pc from 'playcanvas';
import { clamp, type Gender, type GunId, type HeavyId } from '@arena/shared';
import { fileUrl } from '../app/files.ts';
import { kept, type Rgb } from './mesh.ts';
import type { Clip, Joint, Skeleton } from './rig.ts';
import { FullRig, isExtra } from './fullrig.ts';

const FPS = 60;

async function load(path: string): Promise<Response> {
  const url = fileUrl(`models/${path}`);
  const answer = await (window.early?.[url] ?? fetch(url));
  if (!answer.ok) throw new Error(`${path} is missing (${answer.status}).`);
  return answer;
}
const loadJson = async <T>(path: string) => (await load(path)).json() as Promise<T>;
const loadBytes = async (path: string) => (await load(path)).arrayBuffer();
const loadPicture = async (path: string) => createImageBitmap(await (await load(path)).blob(), { premultiplyAlpha: 'none' });

export function textureOf(device: pc.GraphicsDevice, picture: ImageBitmap | HTMLCanvasElement, smooth = false) {
  const texture = new pc.Texture(device, {
    width: picture.width, height: picture.height, format: pc.PIXELFORMAT_SRGBA8, mipmaps: true, anisotropy: 4,
    minFilter: pc.FILTER_LINEAR_MIPMAP_LINEAR, magFilter: smooth ? pc.FILTER_LINEAR : pc.FILTER_NEAREST, addressU: pc.ADDRESS_CLAMP_TO_EDGE,
    addressV: pc.ADDRESS_CLAMP_TO_EDGE, flipY: false,
  });
  texture.setSource(picture);
  return texture;
}

/** Offsets into the binary file that goes with every model. */
interface Part {
  v: number;
  i: number;
  P: number;
  N: number;
  /** Corners of the triangles, in the small format if there are few points. */
  I?: number;
  I16?: number;
  T?: number;
  C?: number;
  UV?: number;
  J?: number;
  W?: number;
}

/** The first dye for cloth. The ones before it are for skin and hair. */
const CLOTH = 6;
/**
 * The fourth byte of a colour holds the number of a dye in its lower three bits, and in the others how much
 * light reaches this point. A dye is multiplied by the colour, which holds what is redder or darker than the rest.
 * Cloth has a colour of its own, and a dye takes its place.
 */
function dyed(colors: Uint8ClampedArray, dyes: (Rgb | null)[]) {
  for (let i = 0; i < colors.length; i += 4) {
    const n = colors[i + 3] & 7;
    const dye = dyes[n];
    const light = dyes.length ? (colors[i + 3] >> 3) / 31 : 1;
    for (let c = 0; c < 3; c++) colors[i + c] = (!dye ? colors[i + c] : n < CLOTH ? (dye[c] * colors[i + c]) / 255 : dye[c]) * light;
    colors[i + 3] = 255;
  }
  return colors;
}

/** `grow` moves the surface outwards, for the light rim. */
function meshOf(device: pc.GraphicsDevice, bin: ArrayBuffer, p: Part, grow = 0, dyes: (Rgb | null)[] = []) {
  const positions = new Float32Array(new Float32Array(bin, p.P, p.v * 3));
  const packed = new Int8Array(bin, p.N, p.v * 4);
  const outward = grow ? new Int8Array(bin, p.T, p.v * 4) : packed;
  const normals = new Float32Array(p.v * 3);
  for (let i = 0; i < p.v; i++) {
    for (let c = 0; c < 3; c++) {
      normals[i * 3 + c] = packed[i * 4 + c] / 127;
      positions[i * 3 + c] += (outward[i * 4 + c] / 127) * grow;
    }
  }
  const mesh = new pc.Mesh(device);
  mesh.setPositions(positions);
  mesh.setNormals(normals);
  if (p.C !== undefined) mesh.setColors32(dyed(new Uint8ClampedArray(bin.slice(p.C, p.C + p.v * 4)), dyes));
  if (p.UV !== undefined) mesh.setUvs(0, new Float32Array(bin, p.UV, p.v * 2));
  if (p.J !== undefined && p.W !== undefined) {
    mesh.setVertexStream(pc.SEMANTIC_BLENDINDICES, Float32Array.from(new Uint8Array(bin, p.J, p.v * 4)), 4, p.v, pc.TYPE_FLOAT32);
    mesh.setVertexStream(pc.SEMANTIC_BLENDWEIGHT, new Uint8Array(bin, p.W, p.v * 4), 4, p.v, pc.TYPE_UINT8, true);
  }
  mesh.setIndices(p.I16 === undefined ? new Uint32Array(bin, p.I!, p.i) : new Uint16Array(bin, p.I16, p.i));
  mesh.update();
  return kept(mesh);
}

const skinOf = (device: pc.GraphicsDevice, joints: Joint[]) =>
  new pc.Skin(device, joints.map((j) => new pc.Mat4().setTranslate(-j.position[0], -j.position[1], -j.position[2])), joints.map((j) => j.name));

// ---- armor

export type ArmorId = 'leatherCoat' | 'runedCoat' | 'thornMail' | 'windCloak';
/** What one gender wears over its clothes. It bends with the body, and a part can glow. */
export interface Armor {
  pieces: Record<ArmorId, { solid?: pc.Mesh; glow?: pc.Mesh }>;
  /** Where the joints of the cloak rest, one below the other. They come after the joints of the body. */
  cloak: Joint['position'][];
}
type ArmorFile = Record<Gender, { cloak: Armor['cloak']; pieces: Record<ArmorId, { solid?: Part; glow?: Part }> }>;
let armorFile: Promise<[ArmorFile, ArrayBuffer]> | null = null;

async function loadArmor(device: pc.GraphicsDevice, gender: Gender, joints: Joint[], body: pc.Skin): Promise<Armor> {
  armorFile ??= Promise.all([loadJson<ArmorFile>('armor.json'), loadBytes('armor.bin')]);
  const [file, bin] = await armorFile;
  const { cloak, pieces } = file[gender];
  const flowing = skinOf(device, [...joints, ...cloak.map((position, i): Joint => ({ name: `cloak${i}`, parent: -1, position }))]);
  const made = Object.entries(pieces).map(([id, parts]) => {
    const skin = id === 'windCloak' ? flowing : body;
    return [id, Object.fromEntries(Object.entries(parts).map(([kind, p]) => [kind, Object.assign(meshOf(device, bin, p), { skin })]))];
  });
  return { pieces: Object.fromEntries(made), cloak };
}

// ---- heroes

type Key = [number, [number, number, number]];
interface RawClip {
  duration: number;
  loop: boolean;
  keys: Record<string, Key[]>;
  root?: Key[];
}
interface HeroFile {
  bones: { n: string; p: number; pos: [number, number, number]; al: [number, number, number, number] }[];
  rootScale: number;
  /** Rotation of whatever the hand holds. */
  weapon: number[];
  meshes: { face: Part; sword: Part; outfits: Cut[]; hair: Cut[] };
}
/** One piece of a hero with many and with few triangles. */
interface Cut {
  high: Part;
  low: Part;
}
export interface HeroModel extends Skeleton {
  gender: Gender;
  armor: Armor;
  /** Bodies with their clothes, and hair, in the order of the choices. */
  outfits: Cut[];
  hair: Cut[];
  /** Makes one of these pieces, coloured, or grown for the light rim. */
  cut(piece: Part, dyes: (Rgb | null)[]): pc.Mesh;
  grown(piece: Part): pc.Mesh;
  face: pc.Mesh;
  sword: ArmModel;
  grip: pc.Quat;
}

const euler = ([rx, ry, rz]: number[]) => {
  const [x, y, z] = [rx, ry, rz].map((v) => (v * Math.PI) / 360);
  return new pc.Quat(0, Math.sin(y), 0, Math.cos(y)).mul(new pc.Quat(Math.sin(x), 0, 0, Math.cos(x))).mul(new pc.Quat(0, 0, Math.sin(z), Math.cos(z)));
};

/** Reads a curve the way the animations were authored: smooth through every key, around the end if it loops. */
function sample(keys: Key[], t: number, length: number, loop: boolean): [number, number, number] {
  const n = keys.length;
  if (n === 1) return keys[0][1];
  let i = n - 1;
  for (let k = 0; k < n; k++) {
    if (keys[k][0] > t) {
      i = k - 1;
      break;
    }
  }
  if (!loop && (i < 0 || i === n - 1)) return keys[Math.max(0, i)][1];
  let [j, t0, t1] = [i + 1, 0, 0];
  if (i < 0) [i, j, t0, t1] = [n - 1, 0, keys[n - 1][0] - length, keys[0][0]];
  else if (i === n - 1) [j, t0, t1] = [0, keys[i][0], keys[0][0] + length];
  else [t0, t1] = [keys[i][0], keys[j][0]];
  const before = i > 0 ? i - 1 : loop ? n - 1 : 0;
  const after = j < n - 1 ? j + 1 : loop ? 0 : n - 1;
  const near = (k: number, to: number) => {
    let v = keys[k][0];
    if (loop) {
      while (v - to > length / 2) v -= length;
      while (to - v > length / 2) v += length;
    }
    return v;
  };
  const [ta, tb] = [near(before, t0), near(after, t1)];
  const h = Math.max(t1 - t0, 1e-6);
  const u = clamp((t - t0) / h);
  const [u2, u3] = [u * u, u * u * u];
  return [0, 1, 2].map((c) => {
    const [p0, p1, p2, p3] = [before, i, j, after].map((k) => keys[k][1][c]);
    const m1 = !loop && i === 0 ? 0 : (p2 - p0) / Math.max(t1 - ta, 1e-6);
    const m2 = !loop && j === n - 1 ? 0 : (p3 - p1) / Math.max(tb - t0, 1e-6);
    return (2 * u3 - 3 * u2 + 1) * p1 + (u3 - 2 * u2 + u) * h * m1 + (3 * u2 - 2 * u3) * p2 + (u3 - u2) * h * m2;
  }) as [number, number, number];
}

function bakeHero(raw: RawClip, file: HeroFile, rest: pc.Quat[]): Clip {
  const { bones } = file;
  const frames = Math.max(2, Math.round(raw.duration * FPS) + 1);
  const turns = new Float32Array(frames * bones.length * 4);
  const root = new Float32Array(frames * 3);
  const rig = new FullRig(bones.map((b) => ({ name: b.n, parent: b.p, position: b.pos })));
  // The movements were made for a body without the extra joints: there every joint hangs on the next known one.
  const above = bones.map((b) => {
    let p = b.p;
    while (p >= 0 && isExtra(bones[p].n)) p = bones[p].p;
    return p;
  });
  for (let f = 0; f < frames; f++) {
    const t = (f / (frames - 1)) * raw.duration;
    const pure: pc.Quat[] = [];
    const world: pc.Quat[] = [];
    bones.forEach((b, i) => {
      if (isExtra(b.n)) return;
      const keys = raw.keys[b.n];
      const q = euler(keys ? sample(keys, t, raw.duration, raw.loop) : [0, 0, 0]);
      pure[i] = above[i] >= 0 ? pure[above[i]].clone().mul(q) : q;
      world[i] = pure[i].clone().mul(rest[i]);
    });
    rig.fill(world);
    bones.forEach((b, i) => {
      const q = b.p >= 0 ? world[b.p].clone().invert().mul(world[i]) : world[i];
      turns.set([q.x, q.y, q.z, q.w], (f * bones.length + i) * 4);
    });
    if (raw.root) root.set(sample(raw.root, t, raw.duration, raw.loop).map((v) => v * file.rootScale), f * 3);
  }
  return { frames, turns, root, seconds: raw.duration, loop: raw.loop, pace: 3.2 };
}

let heroClips: Promise<Record<string, RawClip>> | null = null;
let heroBytes: Promise<ArrayBuffer> | null = null;

async function loadHero(device: pc.GraphicsDevice, gender: Gender): Promise<HeroModel> {
  heroClips ??= loadJson('hero/clips.json');
  heroBytes ??= loadBytes('hero/heroes.bin');
  const [clips, file, bin] = await Promise.all([
    heroClips, loadJson<HeroFile>(`hero/${gender}.json`), heroBytes,
  ]);
  const joints = file.bones.map((b): Joint => ({ name: b.n, parent: b.p, position: b.pos }));
  const rest = file.bones.map((b) => new pc.Quat(...b.al));
  const skin = skinOf(device, joints);
  const { face, sword, outfits, hair } = file.meshes;
  const armor = await loadArmor(device, gender, joints, skin);
  const bent = (mesh: pc.Mesh) => Object.assign(mesh, { skin });
  const w = file.weapon;
  const grip = new pc.Mat4();
  grip.set([w[0], w[1], w[2], 0, w[3], w[4], w[5], 0, w[6], w[7], w[8], 0, 0, 0, 0, 1]);
  return {
    gender, joints, skin, outfits, hair, armor,
    clips: Object.fromEntries(Object.entries(clips).map(([name, raw]) => [name, bakeHero(raw, file, rest)])),
    cut: (piece, dyes) => bent(meshOf(device, bin, piece, 0, dyes)),
    grown: (piece) => bent(meshOf(device, bin, piece, 0.024)),
    face: bent(meshOf(device, bin, face)),
    sword: { mesh: meshOf(device, bin, sword), rim: meshOf(device, bin, sword, 0.018) },
    grip: new pc.Quat().setFromMat4(grip),
  };
}

// ---- weapons

/** A weapon with a slightly bigger copy for the light rim. The hand holds it at its origin, and it points up. */
export interface ArmModel {
  mesh: pc.Mesh;
  rim: pc.Mesh;
}
export interface GunModel extends ArmModel {
  /** Where the bullets leave: along the barrel, and above the grip. */
  muzzle: [number, number];
}
export type ArmId = 'bow' | 'staff' | 'crystal' | 'dagger' | 'fang' | HeavyId;

async function loadArms<Id extends string, More = unknown>(device: pc.GraphicsDevice, name: string) {
  const [file, bin] = await Promise.all([loadJson<Record<Id, Part & More>>(`${name}.json`), loadBytes(`${name}.bin`)]);
  const made = Object.entries<Part & More>(file).map(([id, p]) => [id, { ...p, mesh: meshOf(device, bin, p), rim: meshOf(device, bin, p, 0.014) }]);
  return Object.fromEntries(made) as Record<Id, ArmModel & More>;
}

// ---- monsters

export type MonsterModelId = 'zom' | 'elite' | 'fat' | 'dog';
interface MonsterFile {
  bones: { n: string; p: number; pos: [number, number, number] }[];
  mesh: Part;
  clips: Record<string, { F: number; q: number; r: number; d: number; loop: boolean; v: number }>;
  glow: boolean;
}
export interface MonsterModel extends Skeleton {
  id: MonsterModelId;
  mesh: pc.Mesh;
  texture: pc.Texture;
  glow: pc.Texture | null;
}

async function loadMonster(device: pc.GraphicsDevice, id: MonsterModelId): Promise<MonsterModel> {
  const [file, bin, picture] = await Promise.all([loadJson<MonsterFile>(`mob/${id}.json`), loadBytes(`mob/${id}.bin`), loadPicture(`mob/${id}.png`)]);
  const joints = file.bones.map((b): Joint => ({ name: b.n, parent: b.p, position: b.pos }));
  const skin = skinOf(device, joints);
  const clips = Object.fromEntries(
    Object.entries(file.clips).map(([name, c]): [string, Clip] => {
      const packed = new Int16Array(bin, c.q, c.F * joints.length * 4);
      return [name, {
        frames: c.F, turns: Float32Array.from(packed, (v) => v / 32767), root: new Float32Array(bin, c.r, c.F * 3), seconds: c.d, loop: c.loop, pace: c.v || 1,
      }];
    }),
  );
  return {
    id, joints, skin, clips,
    mesh: Object.assign(meshOf(device, bin, file.mesh), { skin }),
    texture: textureOf(device, picture),
    glow: file.glow ? textureOf(device, await loadPicture(`mob/${id}_e.png`)) : null,
  };
}

export interface Models {
  heroes: Record<Gender, HeroModel>;
  guns: Record<GunId, GunModel>;
  arms: Record<ArmId, ArmModel>;
  monsters: Record<MonsterModelId, MonsterModel>;
}

export async function loadModels(device: pc.GraphicsDevice): Promise<Models> {
  const [male, female, guns, arms, zom, elite, fat, dog] = await Promise.all([
    loadHero(device, 'male'), loadHero(device, 'female'), loadArms<GunId, Pick<GunModel, 'muzzle'>>(device, 'guns'), loadArms<ArmId>(device, 'arms'),
    loadMonster(device, 'zom'), loadMonster(device, 'elite'), loadMonster(device, 'fat'), loadMonster(device, 'dog'),
  ]);
  return { heroes: { male, female }, guns, arms, monsters: { zom, elite, fat, dog } };
}
