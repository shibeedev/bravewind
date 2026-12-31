import * as pc from 'playcanvas';
import type { Vec } from './mesh.ts';

export const random = (a = 1, b?: number) => (b === undefined ? Math.random() * a : a + Math.random() * (b - a));

export interface CubeOptions {
  gravity?: number;
  drag?: number;
  /** Share of speed kept when hitting the ground. Below zero the ground does not stop them. */
  bounce?: number;
  /** Grows by this much over its life, for smoke. */
  grow?: number;
  shadow?: boolean;
  settle?: (x: number, z: number, size: number) => void;
}

const FIELDS = 12;

/** Little cubes of one material, all drawn at once. */
export class Cubes {
  private readonly max: number;
  private readonly o: Required<Omit<CubeOptions, 'settle' | 'shadow'>> & Pick<CubeOptions, 'settle'>;
  /** x, y, z, speed x, y, z, size, life left, life, two angles, spin */
  private readonly data: Float32Array;
  private readonly matrices: Float32Array;
  private readonly buffer: pc.VertexBuffer;
  private readonly part: pc.MeshInstance;
  private count = 0;

  constructor(app: pc.AppBase, cube: pc.Mesh, material: pc.Material, max: number, options: CubeOptions = {}) {
    this.max = max;
    this.o = { gravity: 9.8, drag: 0.6, bounce: 0.35, grow: 0, ...options };
    this.data = new Float32Array(max * FIELDS);
    this.matrices = new Float32Array(max * 16);
    const device = app.graphicsDevice;
    this.buffer = new pc.VertexBuffer(device, pc.VertexFormat.getDefaultInstancingFormat(device), max, {
      usage: pc.BUFFER_DYNAMIC, data: this.matrices.buffer as ArrayBuffer,
    });
    this.part = new pc.MeshInstance(cube, material);
    this.part.setInstancing(this.buffer);
    this.part.cull = false;
    this.part.visible = false;
    const e = new pc.Entity();
    e.addComponent('render', { meshInstances: [this.part], castShadows: options.shadow ?? false, receiveShadows: options.shadow ?? false });
    app.root.addChild(e);
  }

  add(x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number, life: number) {
    if (this.count >= this.max) {
      this.data.copyWithin(0, FIELDS, this.count * FIELDS);
      this.count--;
    }
    this.data.set([x, y, z, vx, vy, vz, size, life, life, random(6.28), random(6.28), random(-9, 9)], this.count++ * FIELDS);
  }

  /** Writes the place of cube `k`. Also used for stains that lie flat. */
  put(k: number, x: number, y: number, z: number, size: number, a: number, b: number, height = size) {
    const [ca, sa, cb, sb] = [Math.cos(a), Math.sin(a), Math.cos(b), Math.sin(b)];
    this.matrices.set([
      ca * size, 0, -sa * size, 0, sa * sb * height, cb * height, ca * sb * height, 0, sa * cb * size, -sb * size, ca * cb * size, 0, x, y, z, 1,
    ], k * 16);
  }
  show(count: number) {
    this.part.visible = count > 0;
    this.part.instancingCount = count;
    if (count) this.buffer.setData(this.matrices.buffer as ArrayBuffer);
  }

  tick(dt: number) {
    const { data: f, o } = this;
    const slow = Math.exp(-o.drag * dt);
    let kept = 0;
    for (let r = 0; r < this.count; r++) {
      const i = r * FIELDS;
      f[i + 7] -= dt;
      if (f[i + 7] <= 0) continue;
      f[i + 4] -= o.gravity * dt;
      for (let c = 0; c < 3; c++) {
        f[i + 3 + c] *= slow;
        f[i + c] += f[i + 3 + c] * dt;
      }
      const half = f[i + 6] * 0.5;
      if (f[i + 1] < half && o.bounce >= 0) {
        f[i + 1] = half;
        if (o.settle && f[i + 4] < -1) {
          o.settle(f[i], f[i + 2], f[i + 6]);
          continue;
        }
        f[i + 4] = Math.abs(f[i + 4]) * o.bounce;
        f[i + 3] *= 0.55;
        f[i + 5] *= 0.55;
        f[i + 11] *= 0.5;
      }
      f[i + 9] += f[i + 11] * dt;
      f[i + 10] += f[i + 11] * 0.7 * dt;
      const left = f[i + 7] / f[i + 8];
      const size = f[i + 6] * Math.min(1, left * 2.2) * (1 + (1 - left) * o.grow);
      this.put(kept, f[i], f[i + 1], f[i + 2], size, f[i + 9], f[i + 10]);
      if (kept !== r) f.copyWithin(kept * FIELDS, i, i + FIELDS);
      kept++;
    }
    this.count = kept;
    this.show(kept);
  }

  clear() {
    this.count = 0;
  }
}

/** Blood and burn marks on the ground. The oldest give way to new ones. */
export class Stains {
  private next = 0;
  private count = 0;
  private changed = false;
  constructor(private readonly cubes: Cubes, private readonly max: number) {}

  add(x: number, z: number, size: number) {
    this.cubes.put(this.next, x, 0.02, z, size, random(6.28), 0, 0.05);
    this.next = (this.next + 1) % this.max;
    this.count = Math.min(this.max, this.count + 1);
    this.changed = true;
  }
  clear() {
    this.next = 0;
    this.count = 0;
    this.changed = true;
  }
  tick() {
    if (this.changed) this.cubes.show(this.count);
    this.changed = false;
  }
}

export type Tint = [number, number, number, number];
/** Light that adds to what is behind it: colour scaled by its strength. */
export const light = (r: number, g: number, b: number, strength = 1): Tint => [r * strength * 255, g * strength * 255, b * strength * 255, strength * 255];
/** Ordinary see-through colour. */
export const veil = (r: number, g: number, b: number, a: number): Tint => [r * 255, g * 255, b * 255, a * 255];

/** Soft edges: none, all around, or only along the sides. */
export type Softness = 'hard' | 'round' | 'sides';
const UVS: Record<Softness, number[]> = {
  hard: [0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5],
  round: [0, 0, 1, 0, 1, 1, 0, 1],
  sides: [0, 0.5, 1, 0.5, 1, 0.5, 0, 0.5],
};

/** Quads that are drawn anew every frame: beams, glows, trails and mist. */
export class Sheets {
  private readonly max: number;
  private readonly positions: Float32Array;
  private readonly colors: Uint8ClampedArray;
  private readonly uvs: Float32Array;
  private readonly mesh: pc.Mesh;
  private readonly part: pc.MeshInstance;
  private count = 0;

  constructor(app: pc.AppBase, material: pc.Material, max: number) {
    this.max = max;
    this.positions = new Float32Array(max * 12);
    this.colors = new Uint8ClampedArray(max * 16);
    this.uvs = new Float32Array(max * 8);
    const indices = new Uint32Array(max * 6);
    for (let i = 0; i < max; i++) indices.set([0, 1, 2, 0, 2, 3].map((v) => i * 4 + v), i * 6);
    this.mesh = new pc.Mesh(app.graphicsDevice);
    this.mesh.clear(true, false, max * 4, max * 6);
    this.mesh.setPositions(this.positions);
    this.mesh.setNormals(new Float32Array(max * 12).map((_, i) => (i % 3 === 1 ? 1 : 0)));
    this.mesh.setColors32(this.colors);
    this.mesh.setUvs(0, this.uvs);
    this.mesh.setIndices(indices);
    this.mesh.update(pc.PRIMITIVE_TRIANGLES, false);
    this.part = new pc.MeshInstance(this.mesh, material);
    this.part.cull = false;
    const e = new pc.Entity();
    e.addComponent('render', { meshInstances: [this.part], castShadows: false, receiveShadows: false });
    app.root.addChild(e);
  }

  quad(a: Vec, b: Vec, c: Vec, d: Vec, ca: Tint, cb = ca, cc = ca, cd = ca, soft: Softness = 'hard') {
    if (this.count >= this.max) return;
    const i = this.count++;
    this.positions.set([...a, ...b, ...c, ...d], i * 12);
    this.colors.set([...ca, ...cb, ...cc, ...cd], i * 16);
    this.uvs.set(UVS[soft], i * 8);
  }

  flush() {
    this.part.visible = this.count > 0;
    if (this.count) {
      this.mesh.setPositions(this.positions, 3, this.count * 4);
      this.mesh.setColors32(this.colors, this.count * 4);
      this.mesh.setUvs(0, this.uvs, 2, this.count * 4);
      this.mesh.update(pc.PRIMITIVE_TRIANGLES, false);
      this.mesh.primitive[0].count = this.count * 6;
    }
    this.count = 0;
  }
}
