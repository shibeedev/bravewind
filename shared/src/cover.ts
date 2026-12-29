import type { Point, Solid } from './map.ts';

/** A house one can walk into. Its walls are ordinary solids, the doorway is the gap between them. */
export interface Building extends Point {
  /** Half length and half depth, walls included. A round one: from its middle to the middle of the wall. */
  hx: number;
  hz: number;
  round: boolean;
  /** Radius of the circle around everything. */
  r: number;
  cos: number;
  sin: number;
  walls: Solid[];
}

/** A patch of grass tall enough to hide in: an ellipse. */
export interface Thicket extends Point {
  rx: number;
  rz: number;
  cos: number;
  sin: number;
}

/** Half the width of every doorway, and half the thickness of every wall. */
export const DOOR = 0.875;
export const WALL = 0.15;

const turned = (degrees: number) => ({ cos: Math.cos((degrees * Math.PI) / 180), sin: Math.sin((degrees * Math.PI) / 180) });
type Turned = Point & { cos: number; sin: number };
/** From the map to the own directions of a turned thing, and back. The door is on the side of positive z. */
export const within = (o: Turned, x: number, z: number): Point => ({
  x: (x - o.x) * o.cos - (z - o.z) * o.sin,
  z: (x - o.x) * o.sin + (z - o.z) * o.cos,
});
export const outward = (o: Turned, x: number, z: number): Point => ({ x: o.x + x * o.cos + z * o.sin, z: o.z - x * o.sin + z * o.cos });

const wall = (at: Point, hx: number, hz: number, turn: { cos: number; sin: number }): Solid => ({
  ...at, r: Math.hypot(hx, hz), box: { hx, hz, ...turn }, low: false, house: true,
});

export function building(x: number, z: number, hx: number, hz: number, degrees: number): Building {
  const turn = turned(degrees);
  const o = { x, z, ...turn };
  const side = (hx - DOOR) / 2;
  return {
    ...o, hx, hz, round: false, r: Math.hypot(hx, hz),
    walls: [
      wall(outward(o, 0, WALL - hz), hx, WALL, turn),
      wall(outward(o, WALL - hx, 0), WALL, hz, turn),
      wall(outward(o, hx - WALL, 0), WALL, hz, turn),
      wall(outward(o, -DOOR - side, hz - WALL), side, WALL, turn),
      wall(outward(o, DOOR + side, hz - WALL), side, WALL, turn),
    ],
  };
}

/** A round tower: straight pieces of wall all around, without the one at the door. */
export function tower(x: number, z: number, r: number): Building {
  const pieces = 11;
  const middle = r - WALL;
  // The slanted pieces next to the door reach into it a little.
  const gap = Math.asin((DOOR + 0.25) / middle);
  const step = (Math.PI * 2 - gap * 2) / pieces;
  const far = middle * Math.cos(step / 2);
  const walls = Array.from({ length: pieces }, (_, i) => {
    const a = gap + step * (i + 0.5);
    return wall({ x: x + Math.sin(a) * far, z: z + Math.cos(a) * far }, middle * Math.sin(step / 2), WALL, { cos: Math.cos(a), sin: Math.sin(a) });
  });
  return { x, z, hx: far, hz: far, round: true, r, cos: 1, sin: 0, walls };
}

export function thicket(x: number, z: number, rx: number, rz: number, degrees: number): Thicket {
  return { x, z, rx, rz, ...turned(degrees) };
}

const inBuilding = (b: Building, x: number, z: number) => {
  const p = within(b, x, z);
  return b.round ? Math.hypot(p.x, p.z) < b.hx : Math.abs(p.x) < b.hx && Math.abs(p.z) < b.hz;
};
const inThicket = (t: Thicket, x: number, z: number) => {
  const p = within(t, x, z);
  return (p.x / t.rx) ** 2 + (p.z / t.rz) ** 2 < 1;
};

/** The places on a map that hide whoever is in them. */
export interface Shelters {
  buildings: readonly Building[];
  thickets: readonly Thicket[];
}
export const buildingAt = (m: Shelters, p: Point) => m.buildings.find((b) => inBuilding(b, p.x, p.z));
export const thicketAt = (m: Shelters, p: Point) => m.thickets.find((t) => inThicket(t, p.x, p.z));

/** Whether the straight line between two spots passes a turned box, made `grow` metres bigger on every side. */
function crosses(s: Solid, a: Point, b: Point, grow: number) {
  const { hx, hz, cos, sin } = s.box!;
  const [p, q] = [a, b].map((v) => within({ x: s.x, z: s.z, cos, sin }, v.x, v.z));
  let [from, to] = [0, 1];
  for (const [start, end, half] of [[p.x, q.x, hx + grow], [p.z, q.z, hz + grow]]) {
    const d = end - start;
    if (Math.abs(d) < 1e-9) {
      if (Math.abs(start) >= half) return false;
      continue;
    }
    const [t0, t1] = [(-half - start) / d, (half - start) / d];
    from = Math.max(from, Math.min(t0, t1));
    to = Math.min(to, Math.max(t0, t1));
  }
  return from < to;
}

const passes = (b: Building, p: Point, q: Point, grow = 0) => {
  const [dx, dz] = [q.x - p.x, q.z - p.z];
  const k = Math.max(0, Math.min(1, ((b.x - p.x) * dx + (b.z - p.z) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(p.x + dx * k - b.x, p.z + dz * k - b.z) < b.r + grow && b.walls.some((w) => crosses(w, p, q, grow));
};
/** The house whose wall is between two spots. Blows, blasts and shots do not get through. */
export const walled = (m: Shelters, p: Point, q: Point) => m.buildings.find((b) => passes(b, p, q));

const far = (p: Point, q: Point) => Math.hypot(p.x - q.x, p.z - q.z);
/** Whether a body of radius `r` bumps into a wall on the straight way to where it can touch `q`. */
const bumps = (b: Building, p: Point, q: Point, r: number) => {
  if (passes(b, p, q)) return true;
  const k = 1 - r / Math.max(r, far(p, q));
  return passes(b, p, { x: p.x + (q.x - p.x) * k, z: p.z + (q.z - p.z) * k }, r - 0.1);
};

/** Which way to walk from one spot towards another: around houses, and in and out through the door. */
export function wayTo(m: Shelters, from: Point, to: Point, r: number): Point {
  const b = m.buildings.find((h) => bumps(h, from, to, r));
  if (!b) return to;
  const step = (side: number) => outward(b, 0, b.hz + side);
  const [inside, outside] = [step(-1.1 - WALL), step(1.1)];
  const l = within(b, from.x, from.z);
  const lined = l.z > 0 && Math.abs(l.x) < Math.max(0.12, DOOR - r);
  const end = inBuilding(b, to.x, to.z);
  if (inBuilding(b, from.x, from.z) || (l.z > 0 && l.z < b.hz + r + 0.1 && Math.abs(l.x) < DOOR)) {
    if (end) return inside;
    return lined ? outside : inside;
  }
  if (end && lined) return inside;
  const goal = end ? outside : to;
  if (!bumps(b, from, goal, r)) return goal;
  const out = r + 0.5;
  const corners = [[1, 1], [1, -1], [-1, 1], [-1, -1]].map(([i, j]) => outward(b, i * (b.hx + out), j * (b.hz + out)));
  const rest = (c: Point) =>
    bumps(b, c, goal, r) ? Math.min(...corners.filter((d) => d !== c && !bumps(b, c, d, r)).map((d) => far(c, d) + far(d, goal))) : far(c, goal);
  const open = corners.filter((c) => far(from, c) > 0.3 && !bumps(b, from, c, r));
  return open.length ? open.reduce((p, q) => (far(from, p) + rest(p) <= far(from, q) + rest(q) ? p : q)) : goal;
}
