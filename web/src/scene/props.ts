import type * as pc from 'playcanvas';
import { DOOR, HOUSES, MILL, VOXEL, clamp, hash, lerp, noise2, smooth, type PropKind } from '@arena/shared';
import { Voxels, blend, hex, shade, type Rgb } from './mesh.ts';

const noise3 = (x: number, y: number, z: number) => {
  const k = Math.floor(z);
  return lerp(noise2(x, y, k * 7.3), noise2(x, y, (k + 1) * 7.3), smooth(z - k));
};
/** A colour that varies a little from cube to cube. */
const rough = (c: Rgb, much: number, x: number, y: number, z: number) => shade(c, 1 + (hash(x, y, z) - 0.5) * much);

const BEAM = hex('#5e3322');
const PLASTER = hex('#c9c3b2');
const STONE = hex('#7f7c74');
const wood = (x: number, y: number, z: number) => rough(hex('#6b452b'), 0.35, x, y, z);

/** Everything from this layer up is taken away while the player is inside. */
const CUT = 9;
/** Doorway in cubes: its width, and its height above the floor. */
const DOORWAY = Math.round((DOOR * 2) / VOXEL);
const DOOR_TOP = 18;
/** The floor lies this deep in the ground, so nobody seems to wade through it. */
export const SUNK = 0.1;
const iron = (x: number, y: number, z: number) => rough(hex('#4b4a4c'), 0.25, x, y, z);
const plank = (x: number, y: number, z: number) => rough(hex(x % 2 ? '#6b3f26' : '#59331f'), 0.2, x, y, z);
/** Boards laid along x, with a joint now and then. */
const boards = (x: number, y: number, z: number) => {
  const row = z >> 2;
  const joint = (x + row * 7) % 19 === 0 || z % 4 === 3;
  return shade(rough(hex(hash(row, 5) > 0.5 ? '#7d5533' : '#8a6039'), 0.12, x >> 2, y, z), joint ? 0.72 : 1);
};
const rug = (u: number, v: number) => {
  const edge = Math.min(1 - Math.abs(u), 1 - Math.abs(v));
  return hex(edge < 0.14 ? '#d8b25e' : edge < 0.3 ? '#7d2a2a' : (Math.round(u * 7) + Math.round(v * 7)) % 2 ? '#98383a' : '#a5453f');
};

/** A house in two parts: walls to the waist with everything inside, and the rest with the roof. */
function split(v: Voxels): [Voxels, Voxels] {
  return [v.layers(0, CUT), v.layers(CUT, v.h)];
}

/** A timber-framed house with a tiled roof. The door stands open on the side of positive z. */
function house({ length, depth, height }: (typeof HOUSES)[number]) {
  const over = 4;
  const w = length + over * 2;
  const d = depth + over * 2;
  const rise = Math.ceil(depth / 2) + over + 2;
  const v = new Voxels(w, height + rise + 6, d);
  const beam = (x: number, y: number, z: number) => rough(BEAM, 0.35, x, y, z);
  const wall = (x: number, y: number, z: number) =>
    noise3(x * 0.16, y * 0.16, z * 0.16) > 0.63 ? rough(STONE, 0.3, x, y, z) : rough(PLASTER, 0.16, x, y, z);
  const [x0, x1, z0, z1] = [over, over + length, over, over + depth];
  const mid = (z0 + z1) / 2;
  const door = w / 2 - DOORWAY / 2;
  const atDoor = (x: number) => x >= door && x < door + DOORWAY;

  v.fill(x0 - 1, 0, z0 - 1, x1 + 1, 2, z1 + 1, (x, y, z) => (z === z1 && atDoor(x) ? (y ? undefined : rough(hex('#8d897e'), 0.3, x, y, z)) : rough(hex('#77736a'), 0.35, x, y, z)));
  v.fill(x0 + 2, 1, z0 + 2, x1 - 2, 2, z1 - 2, null);
  v.fill(x0, 0, z0, x1, 1, z1, (x, y, z) => {
    const [u, k] = [(x + 0.5 - w / 2) / (length * 0.24), (z + 0.5 - mid) / (depth * 0.24)];
    return Math.abs(u) < 1 && Math.abs(k) < 1 ? rug(u, k) : boards(x, y, z);
  });
  v.fill(x0, 1, z0, x1, height, z1, (x, y, z) => {
    const [ax, az] = [Math.min(x - x0, x1 - 1 - x), Math.min(z - z0, z1 - 1 - z)];
    if (ax > 1 && az > 1) return undefined;
    const alongX = az <= ax;
    const t = alongX ? x - x0 : z - z0;
    const n = alongX ? length : depth;
    const post = t < 2 || t >= n - 2 || t % 11 < 2;
    const rail = y < 3 || y >= height - 2 || y === CUT - 1 || y === Math.floor(height * 0.62);
    const brace = y > CUT && (t % 11) - 2 === y % 9 && hash(Math.floor(t / 11), 7) > 0.45;
    return post || rail || brace ? beam(x, y, z) : wall(x, y, z);
  });
  for (let y = height; y < height + rise; y++) {
    const half = depth / 2 - ((y - height) * (depth / 2)) / (rise - over);
    for (let z = Math.ceil(mid - half); half > 0 && z < mid + half; z++) {
      const off = Math.abs(z + 0.5 - mid);
      for (const x of [x0, x1 - 1]) v.set(x, y, z, off < 1 || y % 7 === 0 || off > half - 2 ? beam(x, y, z) : wall(x, y, z));
    }
  }
  const tile = (x: number, y: number, z: number) =>
    shade(blend(hex('#93432e'), hex('#b85a3a'), hash(x >> 1, y, z >> 1)), (y % 3 === 0 ? 0.72 : 1) * (0.85 + hash(x, y, z) * 0.25));
  for (let k = 0; k <= depth / 2 + over; k++) {
    const y = Math.round(height - over * 0.9 + (k * (rise - over + over * 0.9)) / (depth / 2 + over));
    for (const z of [Math.floor(mid - depth / 2 - over + k), Math.ceil(mid + depth / 2 + over - k) - 1]) {
      for (let x = 0; x < w; x++) {
        const rib = x % 12 < 2;
        for (let t = -1; t <= (rib ? 1 : 0); t++) v.set(x, y + t, z, rib ? rough(hex('#5a2b1e'), 0.3, x, y, z) : tile(x, y + t, z));
      }
    }
  }
  v.fill(0, height + rise - 1, Math.floor(mid) - 1, w, height + rise + 1, Math.floor(mid) + 1, (x, y, z) => rough(hex('#6b2f20'), 0.4, x, y, z));

  // The doorway with its frame, and both leaves folded back against the wall.
  v.fill(door - 2, 1, z1 - 2, door + DOORWAY + 2, DOOR_TOP + 2, z1 + 1, beam);
  v.fill(door, 1, z1 - 2, door + DOORWAY, DOOR_TOP, z1 + 1, null);
  for (const x of [door - 9, door + DOORWAY + 2]) {
    v.fill(x, 1, z1, x + 7, DOOR_TOP - 1, z1 + 1, (i, y, z) => (y === 4 || y === 13 ? iron(i, y, z) : plank(i, y, z)));
  }
  const glass = hex('#1b1512');
  const windowed = (x: number, y: number, z: number, along: 'x' | 'z') => {
    const [a, b] = along === 'x' ? [7, 2] : [2, 7];
    v.fill(x, y, z, x + a, y + 6, z + b, beam);
    if (along === 'x') v.fill(x + 1, y + 1, z, x + 6, y + 5, z + 2, (i) => (i === x + 3 ? beam(i, y, z) : glass));
    else v.fill(x, y + 1, z + 1, x + 2, y + 5, z + 6, (_x, j, k) => (k === z + 3 ? beam(j, y, k) : glass));
  };
  for (const x of [x0 + 5, x1 - 12]) windowed(x, CUT + 2, z0, 'x');
  for (const x of [x0, x1 - 2]) windowed(x, CUT + 2, Math.floor(mid) - 3, 'z');

  // Low furniture along the walls: a cupboard, a bench and a stack of firewood.
  v.fill(x0 + 3, 1, z0 + 2, x0 + 15, 8, z0 + 5, (x, y, z) => (y === 7 ? rough(hex('#8a5a34'), 0.2, x, y, z) : x === x0 + 9 || y === 4 ? hex('#3b2117') : wood(x, y, z)));
  v.fill(x1 - 5, 3, mid - 8, x1 - 2, 4, mid + 6, wood).fill(x1 - 4, 1, mid - 7, x1 - 3, 3, mid - 5, wood).fill(x1 - 4, 1, mid + 3, x1 - 3, 3, mid + 5, wood);
  v.fill(x0 + 2, 1, z1 - 11, x0 + 5, 6, z1 - 3, (x, y, z) => ((y + (z >> 1)) % 3 === 0 ? hex('#4a2d1a') : rough(hex('#a9773f'), 0.3, x, y, z)));
  const chimney = Math.floor(mid);
  return split(v.fill(w - 14, height + 4, chimney - 7, w - 9, height + rise + 6, chimney - 2, (x, y, z) => rough(hex('#8a7f73'), 0.4, x, y, z)));
}
/** Top of the chimney, in the house's own directions. */
export const chimneyOf = ({ length, depth, height }: (typeof HOUSES)[number]) => ({
  x: (length / 2 - 7.5) * VOXEL, z: -4.5 * VOXEL, y: (height + Math.ceil(depth / 2) + 12) * VOXEL,
});

const GREENS: [Rgb, Rgb][] = [
  [hex('#2b4420'), hex('#80953f')],
  [hex('#244526'), hex('#688c40')],
  [hex('#434e20'), hex('#9c9a45')],
];
const TREES = [
  { seed: 1, crown: 1.9, trunk: 2.6 },
  { seed: 2, crown: 2.3, trunk: 3 },
  { seed: 3, crown: 1.6, trunk: 2.3 },
];

function tree(variant: number) {
  const { seed, crown, trunk } = TREES[variant];
  const n = Math.ceil((crown * 2 + 1.2) / VOXEL);
  const top = Math.ceil((trunk + crown * 2.1) / VOXEL);
  const v = new Voxels(n, top, n);
  const [c, hy, r] = [n / 2, trunk / VOXEL, crown / VOXEL];
  for (let y = 0; y < hy + r * 0.7; y++) {
    const width = y < 4 ? 2.6 - y * 0.25 : 1.6;
    const bend = Math.sin(y * 0.05 + seed) * 2;
    for (let z = -3; z <= 3; z++) {
      for (let x = -3; x <= 3; x++) {
        if (Math.hypot(x, z) < width) v.set(Math.round(c + x + bend), y, Math.round(c + z), rough(hex('#8a5426'), 0.4, x, y, z));
      }
    }
  }
  const puffs = [[0, hy + r * 0.95, 0, r * 0.6]];
  for (let i = 0; i < 34; i++) {
    const a = i * 2.4 + seed * 3;
    const e = (i / 34) * 1.75 - 0.4;
    const k = 0.7 + hash(i, seed, 2) * 0.16;
    puffs.push([Math.cos(a) * Math.cos(e) * r * k, hy + r * 0.85 + Math.sin(e) * r * 0.8, Math.sin(a) * Math.cos(e) * r * k, r * (0.2 + hash(i, seed, 5) * 0.13)]);
  }
  const [dark, light] = GREENS[variant];
  for (let z = 0; z < n; z++) {
    for (let y = Math.floor(hy - r * 0.3); y < top; y++) {
      for (let x = 0; x < n; x++) {
        let best = 9;
        let up = 0;
        for (const [a, b, d, size] of puffs) {
          const k = ((x - c - a) ** 2 + ((y - b) * 1.2) ** 2 + (z - c - d) ** 2) / (size * size);
          if (k < best) {
            best = k;
            up = (y - b) / size;
          }
        }
        const grain = hash(x >> 1, y >> 1, z >> 1);
        if (best >= 1 + (grain - 0.62) * 0.55) continue;
        v.set(x, y, z, rough(blend(dark, light, clamp(((y - hy + r * 0.2) / (r * 1.9)) * 0.35 + 0.22 + up * 0.3 + grain * 0.34)), 0.22, x, y, z));
      }
    }
  }
  return v;
}

function fir() {
  const [n, top] = [34, 62];
  const c = n / 2;
  const v = new Voxels(n, top, n).fill(c - 1, 0, c - 1, c + 1, 20, c + 1, (x, y, z) => rough(hex('#6d4023'), 0.4, x, y, z));
  for (let y = 10; y < top; y++) {
    const layer = (y - 10) % 9;
    const r = (((top - y) / (top - 10)) * 13 + 1) * (0.62 + 0.38 * (1 - layer / 9));
    for (let z = 0; z < n; z++) {
      for (let x = 0; x < n; x++) {
        const a = Math.atan2(z - c, x - c);
        if (Math.hypot(x - c + 0.5, z - c + 0.5) >= r * (0.8 + 0.25 * hash(Math.round(a * 3), Math.floor(y / 3))) + hash(x, y, z) * 0.8) continue;
        v.set(x, y, z, rough(blend(hex('#1f4a25'), hex('#5c8a35'), layer / 12 + hash(x >> 1, y >> 1, z >> 1) * 0.35), 0.2, x, y, z));
      }
    }
  }
  return v;
}

const bush = () =>
  new Voxels(20, 13, 20).fill(0, 0, 0, 20, 13, 20, (x, y, z) => {
    const grain = hash(x >> 1, y >> 1, z >> 1);
    if (((x - 9.5) / 9) ** 2 + ((y - 3) / 8) ** 2 + ((z - 9.5) / 8) ** 2 >= 0.75 + grain * 0.35) return undefined;
    return rough(blend(hex('#2f5a26'), hex('#7f9c3c'), y / 18 + grain * 0.3), 0.2, x, y, z);
  });

const ROCKS = [[1, 44, 32, 36], [4, 34, 40, 30], [9, 26, 18, 22]];
/** A layered boulder: an egg cut by nine random planes. */
function rock(variant: number) {
  const [seed, w, h, d] = ROCKS[variant];
  const cuts = Array.from({ length: 9 }, (_, i) => {
    const a = hash(i, seed) * 6.28;
    const e = hash(i, seed, 2) * 1.1;
    return [Math.cos(a) * Math.cos(e), Math.sin(e), Math.sin(a) * Math.cos(e), 0.62 + hash(i, seed, 3) * 0.28];
  });
  return new Voxels(w, h, d).fill(0, 0, 0, w, h, d, (x, y, z) => {
    const [px, py, pz] = [((x + 0.5) / w) * 2 - 1, (y + 0.5) / h, ((z + 0.5) / d) * 2 - 1];
    const layer = (hash(y >> 1, seed) - 0.5) * 0.13;
    if (px * px + py * py * 0.9 + pz * pz >= 1.05 || cuts.some((c) => c[0] * px + c[1] * py + c[2] * pz > c[3] + layer)) return undefined;
    const k = noise3(x * 0.12, y * 0.3, z * 0.12);
    return rough(blend(hex('#87867e'), hex('#c9c2a4'), k * 0.7 + (y % 3 === 0 ? -0.12 : 0.1) + py * 0.25), 0.16, x, y, z);
  });
}

function fence() {
  const v = new Voxels(24, 9, 2);
  for (let x = 0; x < 24; x += 5) v.fill(x, 0, 0, x + 2, 9, 2, wood);
  return v.fill(0, 3, 0, 24, 5, 1, wood).fill(0, 6, 0, 24, 8, 1, wood);
}

const barrel = () =>
  new Voxels(8, 10, 8).fill(0, 0, 0, 8, 10, 8, (x, y, z) => {
    const r = Math.hypot(x - 3.5, z - 3.5);
    if (r > (y < 1 || y > 8 ? 3.6 : 4.1)) return undefined;
    return y === 2 || y === 7 ? hex('#4b4a4c') : y === 9 && r < 3 ? hex('#5a3a22') : wood(x, y, z);
  });

function logs() {
  const v = new Voxels(26, 10, 14);
  for (const [cy, cz] of [[2, 3], [2, 9], [7, 6]]) {
    v.fill(0, cy - 3, cz - 3, 26, cy + 4, cz + 4, (x, y, z) => {
      const r = Math.hypot(y - cy, z - cz);
      if (r >= 3) return undefined;
      return x === 0 || x === 25 ? blend(hex('#c79a5c'), hex('#8f6434'), r / 3) : wood(x, y, z);
    });
  }
  return v;
}

const pillar = () =>
  new Voxels(12, 34, 12)
    .fill(0, 0, 0, 12, 3, 12, (x, y, z) => rough(hex('#b3ac98'), 0.25, x, y, z))
    .fill(3, 3, 3, 9, 28, 9, (x, y, z) => (hash(x, y >> 1, z) > 0.94 ? undefined : rough(hex((x + z) % 3 ? '#c2bba6' : '#a39c88'), 0.2, x, y, z)))
    .fill(1, 28, 1, 11, 31, 11, (x, y, z) => (hash(x, y, z) > 0.15 ? rough(hex('#b8b19c'), 0.25, x, y, z) : undefined));

const lamp = () =>
  new Voxels(10, 26, 8)
    .fill(1, 0, 3, 3, 25, 5, wood)
    .fill(1, 22, 3, 9, 24, 5, wood)
    .fill(6, 18, 2, 9, 22, 6, hex('#3a2a1c'));

function dock() {
  const v = new Voxels(34, 10, 14).fill(0, 7, 0, 34, 9, 14, (x, y) => (x % 4 === 3 && y === 8 ? undefined : rough(hex('#7d5230'), 0.35, x >> 2, y, 0)));
  for (const x of [2, 16, 30]) for (const z of [1, 11]) v.fill(x, 0, z, x + 2, 10, z + 2, wood);
  return v;
}

const boat = () =>
  new Voxels(22, 7, 11).fill(0, 0, 0, 22, 7, 11, (x, y, z) => {
    const w = 4.6 * Math.sqrt(Math.max(0, 1 - ((x - 10.5) / 11.4) ** 2));
    const off = Math.abs(z - 5);
    if (off > w + y * 0.12 - 0.3) return undefined;
    if (y > 1 && off < w - 1) return y === 4 && (x === 6 || x === 14) ? wood(x, y, z) : undefined;
    return rough(hex('#8a5a30'), 0.3, x, y, z);
  });

function mill() {
  const n = 48;
  const c = n / 2 - 0.5;
  const v = new Voxels(n, 70, n);
  const stone = (x: number, y: number, z: number) => rough(hex(noise3(x * 0.2, y * 0.2, z * 0.2) > 0.6 ? '#8d8779' : '#c4bca6'), 0.2, x, y, z);
  v.fill(0, 0, 0, n, 70, n, (x, y, z) => {
    const r = Math.hypot(x - c, z - c);
    if (y >= 48) return r < 17 - (y - 48) * 0.82 ? rough(hex(y % 3 ? '#b14a2c' : '#8a3622'), 0.3, x >> 1, y, z >> 1) : undefined;
    const wall = MILL - y * 0.15;
    if (y === 0 && r < wall) return r < 9 ? hex(Math.round(r) % 3 ? '#a08b5b' : '#8a744a') : boards(x, y, z);
    if (r >= wall || r <= wall - 2.3) return undefined;
    return y % 14 < 2 || y === CUT - 1 ? wood(x, y, z) : stone(x, y, z);
  });
  const door = n / 2 - DOORWAY / 2 - 1;
  const wide = DOORWAY + 2;
  v.fill(door - 2, 1, n / 2, door + wide + 2, DOOR_TOP + 2, n, (x, y, z) => (v.has(x, y, z) ? hex('#5e3322') : undefined));
  v.fill(door, 1, n / 2, door + wide, DOOR_TOP, n, null);
  // Sacks of flour along the wall.
  for (const [x, z] of [[9, 14], [13, 9], [34, 9], [38, 14]]) {
    v.fill(x - 3, 1, z - 3, x + 4, 7, z + 4, (i, y, k) => (Math.hypot(i - x, k - z) < 3.2 - (y > 4 ? 1.2 : 0) ? rough(hex('#cdbd97'), 0.16, i, y, k) : undefined));
  }
  return split(v);
}

/** The four sails of the windmill, one cube thick. */
export function sails(device: pc.GraphicsDevice) {
  const n = 58;
  const c = n / 2;
  const v = new Voxels(n, n, 2);
  for (const [i, [ax, ay]] of [[1, 0], [0, 1], [-1, 0], [0, -1]].entries()) {
    for (let t = 2; t < 28; t++) {
      for (let w = -1; w < 6; w++) {
        if (w >= 1 && t < 7) continue;
        const color = w < 1 || t % 5 === 0 || w === 5 ? wood(t, w, i) : rough(hex('#d8cfb8'), 0.15, t, w, i);
        v.set(Math.floor(c + ax * t - ay * w), Math.floor(c + ay * t + ax * w), 0, color);
      }
    }
  }
  return v.build(device, VOXEL, c, 1, c);
}

/** The beam across the two pillars behind an exit. */
export const lintel = (device: pc.GraphicsDevice, metres: number) =>
  new Voxels(Math.round(metres / VOXEL), 5, 8)
    .fill(0, 0, 0, 99, 5, 8, (x, y, z) => (hash(x, y, z) > 0.06 ? rough(hex(y === 4 ? '#c8c1ab' : '#a8a18c'), 0.25, x >> 1, y, z) : undefined))
    .build(device, VOXEL);

const MAKERS: Record<Exclude<PropKind, 'house' | 'mill'>, (variant: number) => Voxels> = {
  tree, fir, bush, rock, fence, barrel, logs, pillar, lamp, dock, boat,
};

/** Builds each model once and hands out the same mesh afterwards. */
export class PropShop {
  private readonly made = new Map<string, pc.Mesh>();
  private readonly device: pc.GraphicsDevice;

  constructor(device: pc.GraphicsDevice) {
    this.device = device;
  }

  mesh(kind: keyof typeof MAKERS, variant: number) {
    const key = `${kind}${variant}`;
    let mesh = this.made.get(key);
    if (!mesh) this.made.set(key, (mesh = MAKERS[kind](variant).build(this.device, VOXEL)));
    return mesh;
  }

  /** The two parts of a house: what stays when somebody walks in, and what is taken away. */
  building(kind: 'house' | 'mill', variant: number) {
    const keys = ['low', 'high'].map((part) => `${kind}${variant}${part}`);
    if (!this.made.has(keys[0])) {
      (kind === 'mill' ? mill() : house(HOUSES[variant])).forEach((v, i) => this.made.set(keys[i], v.build(this.device, VOXEL)));
    }
    return keys.map((key) => this.made.get(key)!);
  }
}
