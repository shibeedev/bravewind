import { BODY, EDGE, collide, distance, walled, type GameMap, type Point } from '@arena/shared';

/** Side of one square in metres: small enough to find the way through every door. */
const CELL = 0.5;
const SIDE = Math.floor((EDGE * 2) / CELL) + 1;
/** The room a body needs, and the room it likes to have around it. */
const NEEDS = BODY + 0.05;
const LIKES = BODY + 0.5;
/** What a step costs in the open, next to something, and through a place to stay away from. */
const [OPEN, TIGHT, SHUNNED] = [10, 17, 150];
/** How far a spot inside of something may be from the next free one, in squares. */
const NEAREST = 4;
const STEPS: [number, number][] = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];

export interface Circle extends Point {
  r: number;
}

/** Finds ways over the map for whoever walks without eyes: around houses, trees, rocks and the pond, and through doors. */
export class Paths {
  /** What each square costs to walk on. 0 is blocked. */
  private readonly cost = new Uint8Array(SIDE * SIDE);
  private readonly map: GameMap;

  constructor(map: GameMap) {
    this.map = map;
    const fits = (at: Point, r: number) => {
      const p = { ...at };
      collide(map, p, r);
      return distance(p.x, p.z, at.x, at.z) < 0.01;
    };
    for (let i = 0; i < this.cost.length; i++) {
      const at = this.spot(i);
      if (Math.max(Math.abs(at.x), Math.abs(at.z)) < EDGE && fits(at, NEEDS)) this.cost[i] = fits(at, LIKES) ? OPEN : TIGHT;
    }
  }

  private spot = (i: number): Point => ({ x: (i % SIDE) * CELL - EDGE, z: Math.floor(i / SIDE) * CELL - EDGE });
  private square(x: number, z: number) {
    const [i, j] = [Math.round((x + EDGE) / CELL), Math.round((z + EDGE) / CELL)];
    return i < 0 || j < 0 || i >= SIDE || j >= SIDE ? -1 : j * SIDE + i;
  }

  /** Whether one can walk there in a straight line. */
  clear(from: Point, to: Point) {
    const parts = Math.ceil(distance(from.x, from.z, to.x, to.z) / 0.2);
    for (let i = 1; i <= parts; i++) {
      if (!this.cost[this.square(from.x + ((to.x - from.x) * i) / parts, from.z + ((to.z - from.z) * i) / parts)]) return false;
    }
    return true;
  }

  /** The free square closest to a spot, on the same side of every wall. */
  private free(p: Point) {
    let [best, near] = [-1, Infinity];
    for (let i = -NEAREST; i <= NEAREST; i++) {
      for (let j = -NEAREST; j <= NEAREST; j++) {
        const n = this.square(p.x + i * CELL, p.z + j * CELL);
        if (!this.cost[n]) continue;
        const at = this.spot(n);
        const d = distance(at.x, at.z, p.x, p.z);
        if (d >= near || walled(this.map, p, at)) continue;
        [best, near] = [n, d];
      }
    }
    return best;
  }

  /** The cheapest way, as spots to walk to one after the other. Empty when there is none. */
  find(from: Point, to: Point, shun: readonly Circle[] = []): Point[] {
    const [start, end] = [this.free(from), this.free(to)];
    if (start < 0 || end < 0) return [];
    // Searched from the end, so that following `next` leads there.
    const spent = new Float64Array(SIDE * SIDE).fill(Infinity);
    const next = new Int32Array(SIDE * SIDE).fill(-1);
    const [sx, sz] = [start % SIDE, Math.floor(start / SIDE)];
    const heap = new Heap();
    spent[end] = 0;
    heap.push(end, 0);
    const done = new Uint8Array(SIDE * SIDE);
    for (let at = heap.pop(); at >= 0 && at !== start; at = heap.pop()) {
      if (done[at]) continue;
      done[at] = 1;
      const x = at % SIDE;
      const z = Math.floor(at / SIDE);
      const more = shun.some((c) => (c.x - x * CELL + EDGE) ** 2 + (c.z - z * CELL + EDGE) ** 2 < c.r ** 2) ? SHUNNED : 0;
      for (const [dx, dz] of STEPS) {
        const i = x + dx;
        const j = z + dz;
        const n = j * SIDE + i;
        if (i < 0 || j < 0 || i >= SIDE || j >= SIDE || !this.cost[n] || done[n]) continue;
        // Never across a corner.
        if (dx && dz && !(this.cost[z * SIDE + i] && this.cost[j * SIDE + x])) continue;
        const sum = spent[at] + (this.cost[n] + more) * (dx && dz ? Math.SQRT2 : 1);
        if (sum >= spent[n] - 1e-6) continue;
        spent[n] = sum;
        next[n] = at;
        const [far, off] = [Math.abs(i - sx), Math.abs(j - sz)];
        heap.push(n, sum + OPEN * (Math.max(far, off) + (Math.SQRT2 - 1) * Math.min(far, off)));
      }
    }
    if (start !== end && next[start] < 0) return [];
    const way = [this.spot(start)];
    for (let at = start; at !== end; at = next[at]) way.push(this.spot(next[at]));
    return way;
  }
}

/** Gives back what costs least first. */
class Heap {
  private readonly items: number[] = [];
  private readonly costs: number[] = [];

  push(item: number, cost: number) {
    const { items, costs } = this;
    let i = items.length;
    for (; i > 0; ) {
      const up = (i - 1) >> 1;
      if (costs[up] <= cost) break;
      [items[i], costs[i]] = [items[up], costs[up]];
      i = up;
    }
    [items[i], costs[i]] = [item, cost];
  }

  /** -1 when nothing is left. */
  pop() {
    const { items, costs } = this;
    if (!items.length) return -1;
    const first = items[0];
    const [item, cost] = [items.pop()!, costs.pop()!];
    const n = items.length;
    if (!n) return first;
    let i = 0;
    for (;;) {
      let down = i * 2 + 1;
      if (down >= n) break;
      if (down + 1 < n && costs[down + 1] < costs[down]) down++;
      if (costs[down] >= cost) break;
      [items[i], costs[i]] = [items[down], costs[down]];
      i = down;
    }
    [items[i], costs[i]] = [item, cost];
    return first;
  }
}

const known = new WeakMap<GameMap, Paths>();
/** Measured once for each map. */
export function pathsOf(map: GameMap) {
  const paths = known.get(map) ?? new Paths(map);
  known.set(map, paths);
  return paths;
}
