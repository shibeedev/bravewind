import { building, buildingAt, outward, thicket, tower, walled, type Building, type Shelters, type Thicket } from './cover.ts';
import { clamp, distance, hash, lerp, noise2 } from './math.ts';
import type { MonsterId } from './monsters.ts';

/** The first map: a village in a forest, by day. Everything here is computed, never random. */
export type PropKind =
  | 'house' | 'mill' | 'tree' | 'fir' | 'bush' | 'rock' | 'fence' | 'barrel' | 'logs' | 'pillar' | 'lamp' | 'dock' | 'boat';

export interface Prop {
  kind: PropKind;
  variant: number;
  x: number;
  z: number;
  /** Degrees around the vertical axis. */
  turn: number;
  scale: number;
}

export interface Solid {
  x: number;
  z: number;
  /** Radius, or half the diagonal of a box. */
  r: number;
  box?: { hx: number; hz: number; cos: number; sin: number };
  /** Shots fly over it. */
  low: boolean;
  house: boolean;
}

export interface Camp {
  kind: MonsterId;
  x: number;
  z: number;
  count: number;
}

export interface Point {
  x: number;
  z: number;
}

/** Nobody walks beyond this. The forest is drawn a little farther. */
export const EDGE = 49.5;
export const DRAWN = 64;
export const POND = { x: 22, z: 15, rx: 9, rz: 6.2 };
/** Three exits. Only one is open at a time. */
export const GATES: Point[] = [
  { x: -43, z: -36 },
  { x: 45, z: -8 },
  { x: -9, z: 44 },
];

/** Two pillars stand behind every exit, this far apart and this far back. */
export const GATE_WIDTH = 5;
export const GATE_BACK = 2.5;

type Line = [number, number][];
export const PATHS: Line[] = [
  [[-43, -36], [-33, -28], [-22, -17], [-10, -7], [0, 0]],
  [[0, 0], [10, -3], [22, -2], [33, -6], [45, -8]],
  [[0, 0], [-2, 10], [-7, 21], [-5, 33], [-9, 44]],
  [[10, -3], [18, -14], [26, -24], [32, -31]],
  [[-7, 21], [-20, 20], [-32, 16]],
  [[-22, -17], [-34, -6], [-32, 16]],
];
/** Bare ground: x, z, radius. */
const CLEARINGS: [number, number, number][] = [
  [0, 0, 5.2],
  [31, -30, 7],
  [-33, 17, 6],
  ...GATES.map((g): [number, number, number] => [g.x, g.z, 3.6]),
  [16, 4, 2.6],
];

export const pondDistance = (x: number, z: number) =>
  Math.hypot((x - POND.x) / POND.rx, (z - POND.z) / POND.rz) + (noise2(x * 0.7, z * 0.7, 3) - 0.5) * 0.22;

const lineDistance = (x: number, z: number, line: Line) => {
  let best = Infinity;
  for (let i = 0; i < line.length - 1; i++) {
    const [ax, az] = line[i];
    const [bx, bz] = line[i + 1];
    const t = clamp(((x - ax) * (bx - ax) + (z - az) * (bz - az)) / ((bx - ax) ** 2 + (bz - az) ** 2));
    best = Math.min(best, distance(x, z, lerp(ax, bx, t), lerp(az, bz, t)));
  }
  return best;
};
export const pathDistance = (x: number, z: number) =>
  Math.min(...PATHS.map((p) => lineDistance(x, z, p))) + (noise2(x * 0.8, z * 0.8, 5) - 0.5) * 1.1;
/** Below 1 the ground is bare. */
export const clearing = (x: number, z: number) =>
  Math.min(...CLEARINGS.map(([a, b, r]) => distance(x, z, a, b) / r)) + (noise2(x * 1.1, z * 1.1, 8) - 0.5) * 0.3;

/** Size of the three house models up to the roof, and the radius of the windmill at its foot, in cubes. */
export const HOUSES = [
  { length: 56, depth: 42, height: 26 },
  { length: 48, depth: 38, height: 29 },
  { length: 44, depth: 36, height: 24 },
] as const;
export const MILL = 21;
export const VOXEL = 0.125;

const round = (x: number, z: number, r: number, low = false): Solid => ({ x, z, r, low, house: false });
const boxed = (x: number, z: number, hx: number, hz: number, turn: number): Solid => ({
  x,
  z,
  r: Math.hypot(hx, hz),
  box: { hx, hz, cos: Math.cos((turn * Math.PI) / 180), sin: Math.sin((turn * Math.PI) / 180) },
  low: true,
  house: false,
});

/** Houses are not one solid thing: they have walls and a door. */
const buildingOf = ({ kind, variant, x, z, turn }: Prop): Building | null => {
  if (kind === 'mill') return tower(x, z, MILL * VOXEL);
  if (kind !== 'house') return null;
  const { length, depth } = HOUSES[variant];
  return building(x, z, (length / 2) * VOXEL, (depth / 2) * VOXEL, turn);
};

const solidOf = ({ kind, variant, x, z, turn, scale }: Prop): Solid | null => {
  switch (kind) {
    case 'tree':
    case 'fir':
      return round(x, z, 0.45 * scale);
    case 'bush':
      return round(x, z, 0.7 * scale, true);
    case 'rock':
      return round(x, z, [2.1, 1.7, 1.2][variant] * scale);
    case 'fence':
      return boxed(x, z, 1.5, 0.2, turn);
    case 'barrel':
      return round(x, z, 0.5, true);
    case 'logs':
      return round(x, z, 0.7, true);
    case 'pillar':
      return round(x, z, 0.7);
    case 'lamp':
      return round(x - 0.35, z, 0.3);
    default:
      return null;
  }
};

const FIXED: [PropKind, number, number, number, number, number?][] = [
  ['house', 0, 0, -9.5, 5], ['house', 1, 8.2, -10.8, -8], ['house', 2, -12, 2, 70], ['house', 0, 8.5, 6.5, -15],
  ['house', 1, -11, 11.5, 30], ['house', 2, 4.5, 15, -60], ['house', 0, -17, -4.5, 110], ['house', 1, 24, -9.5, 10],
  ['house', 2, 20, 4, -5], ['mill', 0, 37, -37.5, 0],
  ['pillar', 0, -1.6, -4.4, 12], ['pillar', 0, 4.6, 2.6, 12],
  ...Array.from({ length: 7 }, (_, i): [PropKind, number, number, number, number] => [
    'pillar', 0, -33 + Math.cos(i * 0.9) * 7.2, 17 + Math.sin(i * 0.9) * 7.2, i * 25,
  ]),
  ['lamp', 0, -4.4, 3.4, 0], ['lamp', 0, 4.2, -4.6, 0], ['lamp', 0, 13.5, -5.8, 0], ['lamp', 0, -5.6, 8, 0],
  ['lamp', 0, 26, -4.8, 0], ['lamp', 0, -15.5, -10, 0],
  ...GATES.flatMap((g): [PropKind, number, number, number, number][] => [
    ['lamp', 0, g.x - 3.6, g.z + 2.2, 0], ['lamp', 0, g.x + 3.9, g.z + 2.2, 0],
    ['pillar', 0, g.x - GATE_WIDTH / 2, g.z - GATE_BACK, 0], ['pillar', 0, g.x + GATE_WIDTH / 2, g.z - GATE_BACK, 0],
  ]),
  ['fence', 0, -5, -7.4, 80], ['fence', 0, 12.6, -8.4, 80], ['fence', 0, -8.2, 7.3, 20], ['fence', 0, 13, 9.4, -70],
  ['fence', 0, -15.6, 9, 0], ['fence', 0, 4.6, 20.6, 20], ['fence', 0, 28.6, -10, -80], ['fence', 0, -20.6, -1.6, 10],
  ['fence', 0, 25, -29, 60], ['fence', 0, 36, -25.4, -20], ['fence', 0, -27, 25, 40], ['fence', 0, -40.6, 21, -70],
  ['barrel', 0, 3.4, -6.2, 0], ['barrel', 0, 2.6, -5.9, 0], ['barrel', 0, -8.9, 5.8, 0], ['barrel', 0, 13, 5.4, 0],
  ['barrel', 0, 20.2, -7.6, 0], ['barrel', 0, -7.8, 13.4, 0], ['barrel', 0, 33.4, -35, 0],
  ['logs', 0, -5.6, -1, 70], ['logs', 0, 5.4, 9.8, -15], ['logs', 0, 28, -33, 40],
  ['dock', 0, 27.4, 14.6, -14], ['boat', 0, 20.6, 13.2, 28],
];

export const CAMPS: Camp[] = [
  { kind: 'zombie', x: 0, z: 1, count: 4 }, { kind: 'zombie', x: -15, z: -13, count: 3 },
  { kind: 'zombie', x: 14, z: -1, count: 3 }, { kind: 'zombie', x: -4, z: 17, count: 3 },
  { kind: 'zombie', x: -24, z: 20, count: 3 }, { kind: 'zombie', x: 22, z: -18, count: 3 },
  { kind: 'zombie', x: -29, z: -24, count: 3 }, { kind: 'zombie', x: -5, z: 31, count: 3 },
  { kind: 'zombie', x: 36, z: -6, count: 3 },
  { kind: 'hound', x: -36, z: -2, count: 3 }, { kind: 'hound', x: 38, z: 10, count: 3 },
  { kind: 'hound', x: 13, z: 32, count: 3 }, { kind: 'hound', x: -10, z: -33, count: 3 },
  { kind: 'elite', x: -33, z: 17, count: 2 }, { kind: 'elite', x: 14, z: -26, count: 1 },
  { kind: 'elite', x: -19, z: 35, count: 1 }, { kind: 'elite', x: 38, z: -19, count: 1 },
  { kind: 'bloater', x: -8, z: -5, count: 1 }, { kind: 'bloater', x: 29, z: -4, count: 1 },
  { kind: 'bloater', x: -24, z: -32, count: 1 }, { kind: 'bloater', x: 5, z: 25, count: 1 },
  { kind: 'bloater', x: 31, z: 27, count: 1 }, { kind: 'bloater', x: -38, z: -14, count: 1 },
  { kind: 'boss', x: 31, z: -30, count: 1 },
];

const SPAWN_SPOTS: [number, number][] = [
  [-44, -18], [-46, 6], [-42, 32], [-26, 43], [-27, -42], [-6, -44], [14, -40], [46, -30],
  [46, 18], [42, 38], [24, 42], [6, 43], [-14, -22], [-20, 8], [16, 22], [34, 2],
];

export interface GameMap extends Shelters {
  buildings: Building[];
  thickets: Thicket[];
  props: Prop[];
  solids: Solid[];
  spawns: Point[];
  near: (x: number, z: number) => readonly Solid[];
}

/** No tall grass this close to an exit: nobody lies in wait there unseen. */
export const OPEN_AROUND_EXITS = 8;

/** Tall grass between the houses, placed by hand: x, z, half length, half width, turn. */
const VILLAGE_THICKETS: [number, number, number, number, number][] = [
  [-6.6, -12.4, 2.1, 1.5, 70], [13.3, -14, 2.2, 1.4, 85], [6, 1, 1.8, 1.2, 15], [-1.6, 15.8, 2, 1.4, 75], [12.4, 12.8, 2.4, 1.5, 10],
  [-17.4, 4.2, 2.3, 1.6, 60], [-4.6, 5.4, 1.6, 1.2, 20], [28.8, -14.2, 2.2, 1.5, 40], [15.6, 1.6, 1.6, 1.3, 0], [0.4, 21.6, 2, 1.4, 15],
];

/** Patches of tall grass: the village ones, and more on a shaken grid in the forest. */
function growThickets(solids: Solid[], buildings: Building[]): Thicket[] {
  const step = 9.5;
  const n = Math.floor(EDGE / step);
  const found = VILLAGE_THICKETS.map((t) => thicket(...t));
  for (let i = -n; i <= n; i++) {
    for (let j = -n; j <= n; j++) {
      const x = (i + (hash(i, j, 401) - 0.5) * 0.7) * step;
      const z = (j + (hash(i, j, 402) - 0.5) * 0.7) * step;
      const long = 1.9 + hash(i, j, 403) * 1.1;
      const short = 1.4 + hash(i, j, 404) * 0.5;
      if (hash(i, j, 405) > 0.6 || Math.max(Math.abs(x), Math.abs(z)) + long > EDGE) continue;
      if (GATES.some((g) => distance(x, z, g.x, g.z) < OPEN_AROUND_EXITS + long)) continue;
      if (pathDistance(x, z) < short + 0.5 || clearing(x, z) < 1.3 || pondDistance(x, z) < 1.45) continue;
      if (buildings.some((b) => distance(x, z, b.x, b.z) < b.r + long)) continue;
      if (solids.some((s) => distance(x, z, s.x, s.z) < s.r + long)) continue;
      if (found.some((t) => distance(x, z, t.x, t.z) < Math.max(t.rx, t.rz) + long + 2)) continue;
      found.push(thicket(x, z, long, short, Math.floor(hash(i, j, 406) * 180)));
    }
  }
  return found;
}

const CELL = 6;
const cellOf = (x: number, z: number) => (Math.floor(x / CELL) + 512) * 1024 + Math.floor(z / CELL) + 512;
const NONE: readonly Solid[] = [];

function build(): GameMap {
  const props: Prop[] = FIXED.map(([kind, variant, x, z, turn, scale = 1]) => ({ kind, variant, x, z, turn, scale }));
  const buildings = props.map(buildingOf).filter((b) => b !== null);
  const solids = [...props.map(solidOf).filter((s) => s !== null), ...buildings.flatMap((b) => b.walls)];
  const quiet: Point[] = [
    ...CAMPS.filter((c) => c.kind === 'boss'), ...SPAWN_SPOTS.map(([x, z]) => ({ x, z })), ...buildings.map((b) => outward(b, 0, b.hz + 1.5)),
  ];
  const thickets = growThickets(solids, buildings);

  /** Fills the wild parts with one kind of prop on a shaken grid. */
  const scatter = (seed: number, step: number, gap: number, chance: (x: number, z: number) => number, make: (n: number) => Omit<Prop, 'x' | 'z' | 'turn'>) => {
    const n = Math.ceil(DRAWN / step);
    for (let i = -n; i <= n; i++) {
      for (let j = -n; j <= n; j++) {
        const x = (i + (hash(i, j, seed) - 0.5) * 0.8) * step;
        const z = (j + (hash(i, j, seed + 1) - 0.5) * 0.8) * step;
        const wild = Math.max(Math.abs(x), Math.abs(z)) > EDGE + 1;
        if (hash(i, j, seed + 2) > (wild ? Math.max(0.8, chance(x, z)) : chance(x, z))) continue;
        const prop: Prop = { ...make(hash(i, j, seed + 3)), x, z, turn: Math.floor(hash(i, j, seed + 4) * 360) };
        const solid = solidOf(prop);
        const r = solid ? solid.r : 0.5;
        if (pathDistance(x, z) < 1.7 + r || clearing(x, z) < 1.15 || pondDistance(x, z) < 1.22 + r / 6) continue;
        if (solids.some((s) => distance(x, z, s.x, s.z) < s.r + r + gap)) continue;
        if (quiet.some((q) => distance(x, z, q.x, q.z) < r + 3)) continue;
        if (buildings.some((b) => distance(x, z, b.x, b.z) < b.r + r)) continue;
        if (thickets.some((t) => distance(x, z, t.x, t.z) < Math.max(t.rx, t.rz) + r)) continue;
        props.push(prop);
        if (solid) solids.push(solid);
      }
    }
  };
  const forest = (x: number, z: number) => (noise2(x * 0.07, z * 0.07, 61) - 0.36) * 2.1 * clamp((Math.hypot(x, z) - 14) / 14);
  scatter(100, 9.5, 1.6, (x, z) => 0.12 + forest(x, z) * 0.45, (n) => ({
    kind: 'rock', variant: Math.floor(n * 3), scale: 0.8 + hash(n * 97) * 0.55,
  }));
  scatter(200, 4.4, 1.5, forest, (n) => ({
    kind: n > 0.72 ? 'fir' : 'tree', variant: Math.floor(hash(n * 53) * 3), scale: 0.95 + hash(n * 31) * 0.4,
  }));
  scatter(300, 5.6, 0.9, (x, z) => 0.1 + forest(x, z) * 0.5, (n) => ({
    kind: 'bush', variant: 0, scale: 0.8 + n * 0.5,
  }));

  const cells = new Map<number, Solid[]>();
  for (const s of solids) {
    const reach = s.r + 1.6;
    const seen = new Set<number>();
    for (let x = s.x - reach; x <= s.x + reach + CELL; x += CELL) {
      for (let z = s.z - reach; z <= s.z + reach + CELL; z += CELL) {
        const key = cellOf(Math.min(x, s.x + reach), Math.min(z, s.z + reach));
        if (seen.has(key)) continue;
        seen.add(key);
        const cell = cells.get(key);
        if (cell) cell.push(s);
        else cells.set(key, [s]);
      }
    }
  }
  const map: GameMap = { props, solids, buildings, thickets, spawns: [], near: (x, z) => cells.get(cellOf(x, z)) ?? NONE };
  map.spawns = SPAWN_SPOTS.map(([x, z]) => settle(map, { x, z }, 0.6));
  return map;
}

/** Pushes a body of radius `r` out of everything solid, the pond and the edge of the map. */
export function collide(map: GameMap, p: Point, r: number) {
  for (const s of map.near(p.x, p.z)) {
    const dx = p.x - s.x;
    const dz = p.z - s.z;
    if (s.box) {
      const { hx, hz, cos, sin } = s.box;
      const lx = dx * cos - dz * sin;
      const lz = dx * sin + dz * cos;
      const ox = hx + r - Math.abs(lx);
      const oz = hz + r - Math.abs(lz);
      if (ox <= 0 || oz <= 0) continue;
      const a = ox < oz ? ox * Math.sign(lx || 1) : 0;
      const b = ox < oz ? 0 : oz * Math.sign(lz || 1);
      p.x += a * cos + b * sin;
      p.z += -a * sin + b * cos;
    } else {
      const d = Math.hypot(dx, dz) || 0.01;
      const need = s.r + r;
      if (d < need) {
        p.x += (dx / d) * (need - d);
        p.z += (dz / d) * (need - d);
      }
    }
  }
  const deep = 1.1 - pondDistance(p.x, p.z);
  if (deep > 0) {
    const a = Math.atan2(p.z - POND.z, p.x - POND.x);
    p.x += Math.cos(a) * deep * POND.rz;
    p.z += Math.sin(a) * deep * POND.rz;
  }
  p.x = clamp(p.x, -EDGE, EDGE);
  p.z = clamp(p.z, -EDGE, EDGE);
}

/** What stops a shot of radius `r` at this spot, if anything. */
export function solidAt(map: GameMap, x: number, z: number, r = 0): Solid | null {
  for (const s of map.near(x, z)) {
    if (s.low) continue;
    const dx = x - s.x;
    const dz = z - s.z;
    if (s.box) {
      const { hx, hz, cos, sin } = s.box;
      if (Math.abs(dx * cos - dz * sin) < hx + r && Math.abs(dx * sin + dz * cos) < hz + r) return s;
    } else if (Math.hypot(dx, dz) < s.r + r) return s;
  }
  return null;
}

/** The closest free spot found by pushing a point out of things a few times. */
export function settle(map: GameMap, p: Point, r: number): Point {
  const q = { x: p.x, z: p.z };
  for (let i = 0; i < 12; i++) {
    const { x, z } = q;
    collide(map, q, r);
    if (Math.abs(q.x - x) + Math.abs(q.z - z) < 1e-4) break;
  }
  return q;
}

/** Where something aimed at `to` comes down: not beyond the wall of a house one of the two is in. */
export function shelteredAim(map: GameMap, from: Point, to: Point): Point {
  if (buildingAt(map, from) === buildingAt(map, to) || !walled(map, from, to)) return to;
  const d = distance(from.x, from.z, to.x, to.z);
  let best = from;
  for (let i = 0.2; i < d; i += 0.2) {
    const p = { x: from.x + ((to.x - from.x) * i) / d, z: from.z + ((to.z - from.z) * i) / d };
    if (walled(map, from, p)) break;
    best = p;
  }
  return best;
}

/** Where a jump of `reach` metres ends: the farthest free spot before a house. */
export function jumpTo(map: GameMap, from: Point, angle: number, reach: number, r: number): Point {
  let best: Point = { x: from.x, z: from.z };
  for (let d = 0.25; d <= reach + 1e-6; d += 0.25) {
    const p = { x: from.x + Math.sin(angle) * d, z: from.z + Math.cos(angle) * d };
    if (solidAt(map, p.x, p.z, r)?.house) break;
    const q = { ...p };
    collide(map, q, r);
    if (distance(p.x, p.z, q.x, q.z) < 0.02) best = p;
  }
  return best;
}

export const MAP: GameMap = build();
