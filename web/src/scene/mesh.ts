import * as pc from 'playcanvas';
import { clamp, lerp } from '@arena/shared';

export type Rgb = [number, number, number];
export type Vec = [number, number, number];

export const hex = (h: string): Rgb => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
export const shade = (c: Rgb, k: number): Rgb => [c[0] * k, c[1] * k, c[2] * k];
export const blend = (a: Rgb, b: Rgb, t: number): Rgb => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];

/** The engine throws a mesh away with the last thing that shows it. Ours are shared and stay. */
export function kept(mesh: pc.Mesh) {
  mesh.incRefCount();
  return mesh;
}

/** Collects flat coloured faces and turns them into one mesh. */
export class MeshBuilder {
  readonly positions: number[] = [];
  readonly normals: number[] = [];
  readonly colors: number[] = [];
  readonly indices: number[] = [];

  /** A quad, with an optional brightness for each corner. */
  quad(a: Vec, b: Vec, c: Vec, d: Vec, normal: Vec, color: Rgb, light?: number[]) {
    const first = this.positions.length / 3;
    for (const p of [a, b, c, d]) {
      this.positions.push(...p);
      this.normals.push(...normal);
    }
    for (let i = 0; i < 4; i++) {
      const k = light ? light[i] : 1;
      this.colors.push(clamp(color[0] * k, 0, 255), clamp(color[1] * k, 0, 255), clamp(color[2] * k, 0, 255), 255);
    }
    // Splits along the brighter diagonal, so corner shadows do not look torn.
    const flip = light && light[0] + light[2] < light[1] + light[3];
    const order = flip ? [1, 2, 3, 1, 3, 0] : [0, 1, 2, 0, 2, 3];
    this.indices.push(...order.map((i) => first + i));
  }

  /** Gives the upper corners of the last quad another colour. */
  tip(color: Rgb) {
    const start = this.colors.length - 8;
    for (const corner of [start, start + 4]) for (let i = 0; i < 3; i++) this.colors[corner + i] = color[i];
  }

  build(device: pc.GraphicsDevice): pc.Mesh {
    const mesh = new pc.Mesh(device);
    mesh.setPositions(this.positions);
    mesh.setNormals(this.normals);
    mesh.setColors32(new Uint8ClampedArray(this.colors));
    mesh.setIndices(this.indices);
    mesh.update();
    return kept(mesh);
  }
}

/** Brightness of a corner touched by 3, 2, 1 or 0 neighbours. */
const CORNER = [0.46, 0.66, 0.84, 1];
/** Visible sides: outward normal and the two directions along the face. The bottom is never seen. */
const SIDES: [Vec, Vec, Vec][] = [
  [[1, 0, 0], [0, 1, 0], [0, 0, 1]],
  [[-1, 0, 0], [0, 0, 1], [0, 1, 0]],
  [[0, 1, 0], [0, 0, 1], [1, 0, 0]],
  [[0, 0, 1], [1, 0, 0], [0, 1, 0]],
  [[0, 0, -1], [0, 1, 0], [1, 0, 0]],
];

type Paint = Rgb | null | undefined | ((x: number, y: number, z: number) => Rgb | null | undefined);

/** A small box of coloured cubes. Hidden faces are dropped and corners darkened. */
export class Voxels {
  readonly w: number;
  readonly h: number;
  readonly d: number;
  private readonly cells: Int32Array;

  constructor(w: number, h: number, d: number) {
    this.w = w;
    this.h = h;
    this.d = d;
    this.cells = new Int32Array(w * h * d).fill(-1);
  }

  private at(x: number, y: number, z: number) {
    return x + this.w * (y + this.h * z);
  }
  private inside(x: number, y: number, z: number) {
    return x >= 0 && y >= 0 && z >= 0 && x < this.w && y < this.h && z < this.d;
  }

  set(x: number, y: number, z: number, c: Rgb | null) {
    if (!this.inside(x, y, z)) return;
    const [r, g, b] = c ? c.map((v) => clamp(v, 0, 255)) : [0, 0, 0];
    this.cells[this.at(x, y, z)] = c ? (r << 16) | (g << 8) | b : -1;
  }
  has(x: number, y: number, z: number) {
    return this.inside(x, y, z) && this.cells[this.at(x, y, z)] >= 0;
  }

  /** Paints a block. A function may return undefined to leave a cube as it is, or null to clear it. */
  fill(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, paint: Paint) {
    for (let z = z0; z < z1; z++) {
      for (let y = y0; y < y1; y++) {
        for (let x = x0; x < x1; x++) {
          const c = typeof paint === 'function' ? paint(x, y, z) : paint;
          if (c !== undefined) this.set(x, y, z, c);
        }
      }
    }
    return this;
  }

  /** A copy with only the layers from `y0` up to `y1`, at the same height. */
  layers(y0: number, y1: number) {
    const copy = new Voxels(this.w, y1, this.d);
    for (let z = 0; z < this.d; z++) for (let y = y0; y < y1; y++) for (let x = 0; x < this.w; x++) copy.cells[copy.at(x, y, z)] = this.cells[this.at(x, y, z)];
    return copy;
  }

  /** `size` is the edge of one cube, and `cx`, `cy`, `cz` the cube that ends up at the origin. */
  build(device: pc.GraphicsDevice, size: number, cx = this.w / 2, cz = this.d / 2, cy = 0): pc.Mesh {
    const out = new MeshBuilder();
    for (let z = 0; z < this.d; z++) {
      for (let y = 0; y < this.h; y++) {
        for (let x = 0; x < this.w; x++) {
          const v = this.cells[this.at(x, y, z)];
          if (v >= 0) this.faces(out, x, y, z, [(v >> 16) & 255, (v >> 8) & 255, v & 255], size, [cx, cy, cz]);
        }
      }
    }
    return out.build(device);
  }

  private faces(out: MeshBuilder, x: number, y: number, z: number, color: Rgb, size: number, origin: Vec) {
    for (const [n, u, w] of SIDES) {
      const [a, b, c] = [x + n[0], y + n[1], z + n[2]];
      if (this.has(a, b, c)) continue;
      const base = [x + (n[0] > 0 ? 1 : 0), y + (n[1] > 0 ? 1 : 0), z + (n[2] > 0 ? 1 : 0)];
      const corner = (i: number, j: number) => base.map((v, k) => (v + u[k] * i + w[k] * j - origin[k]) * size) as Vec;
      const near = (i: number, j: number) => this.has(a + u[0] * i + w[0] * j, b + u[1] * i + w[1] * j, c + u[2] * i + w[2] * j);
      const light = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => {
        const [p, q] = [near(i, 0), near(0, j)];
        return CORNER[p && q ? 0 : 3 - (Number(p) + Number(q) + Number(near(i, j)))];
      });
      out.quad(corner(0, 0), corner(1, 0), corner(1, 1), corner(0, 1), n, color, light);
    }
  }
}
