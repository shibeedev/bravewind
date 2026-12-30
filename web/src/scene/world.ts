import * as pc from 'playcanvas';
import {
  DRAWN, GATES, GATE_BACK, GATE_WIDTH, MAP, POND, VOXEL, buildingAt, clamp, clearing, distance, hash, lerp, noise2, outward, pathDistance,
  pondDistance, smooth, type Building, type PropKind, type Thicket,
} from '@arena/shared';
import { glowing, matte, opening, swaying } from './materials.ts';
import { MeshBuilder, Voxels, blend, hex, shade, type Vec } from './mesh.ts';
import { PropShop, SUNK, lintel, sails } from './props.ts';

const SIZE = DRAWN * 2;
const TEXELS = 8;
const GRASS = [hex('#46593a'), hex('#4c5f3a'), hex('#54683c'), hex('#40533a'), hex('#5b6d40')];
const DIRT = [hex('#655638'), hex('#5c4f33'), hex('#6d5e3e'), hex('#53472f'), hex('#746645')];
const MUD = hex('#2f2c22');
const SWAYS: PropKind[] = ['tree', 'fir', 'bush'];
/** Edge of one patch of grass. Patches are made when the camera comes near and dropped behind it. */
const PATCH = 8;
const PATCH_NEAR = 23;
const PATCH_FAR = 30;

/** Distances to paths, clearings and pond on a coarse grid: asked for a million times while painting. */
class Field {
  private readonly n: number;
  private readonly values: Float32Array;
  constructor(f: (x: number, z: number) => number, private readonly step = 0.5) {
    this.n = Math.ceil(SIZE / step) + 2;
    this.values = new Float32Array(this.n * this.n);
    for (let j = 0; j < this.n; j++) for (let i = 0; i < this.n; i++) this.values[j * this.n + i] = f(i * step - DRAWN, j * step - DRAWN);
  }
  at(x: number, z: number) {
    const u = clamp((x + DRAWN) / this.step, 0, this.n - 1.001);
    const v = clamp((z + DRAWN) / this.step, 0, this.n - 1.001);
    const [i, j] = [Math.floor(u), Math.floor(v)];
    const o = j * this.n + i;
    return lerp(lerp(this.values[o], this.values[o + 1], u - i), lerp(this.values[o + this.n], this.values[o + this.n + 1], u - i), v - j);
  }
}

const groundHeight = (pond: number) => (pond < 1.12 ? -1.1 * smooth((1.12 - pond) / 0.3) : 0);

/** People have trodden the grass away in front of every door. */
const DOORSTEPS = MAP.buildings.map((b) => outward(b, 0, b.hz + 0.9));
const trodden = (x: number, z: number) => Math.min(clearing(x, z), ...DOORSTEPS.map((d) => distance(x, z, d.x, d.z) / 1.7));

/** The village and the forest around it, built from the shared map. */
export class World {
  private readonly app: pc.AppBase;
  private readonly device: pc.GraphicsDevice;
  private readonly plain: pc.StandardMaterial;
  private readonly wavy: pc.StandardMaterial;
  private readonly path = new Field(pathDistance);
  private readonly bare = new Field(trodden);
  private readonly pond = new Field(pondDistance);
  private readonly patches = new Map<string, pc.Entity | null>();
  private sail!: pc.Entity;
  /** What is taken away from each house while the player is in it. */
  private readonly roofs = new Map<Building, pc.Entity[]>();
  private entered: Building | undefined;
  private boat: pc.Entity | null = null;

  constructor(app: pc.AppBase) {
    this.app = app;
    this.device = app.graphicsDevice;
    this.plain = opening(matte());
    this.plain.update();
    this.wavy = swaying(this.device);
    this.layGround();
    this.fillPond();
    const shop = new PropShop(this.device);
    const lampGlow = new Voxels(3, 3, 3).fill(0, 0, 0, 3, 3, 3, hex('#ffd98a')).build(this.device, VOXEL);
    const lampLight = glowing('#ffc766', 0.8);
    this.build(shop, lampGlow, lampLight);
    for (const p of MAP.props) {
      if (p.kind === 'house' || p.kind === 'mill') continue;
      const y = p.kind === 'dock' ? -0.85 : p.kind === 'boat' ? -0.45 : 0;
      const e = this.place(shop.mesh(p.kind, p.variant), p.x, y, p.z, p.turn, p.kind === 'logs' ? p.scale * 0.55 : p.scale, SWAYS.includes(p.kind) ? this.wavy : this.plain);
      if (p.kind === 'lamp') this.place(lampGlow, p.x + 0.3, 2.45, p.z, 0, 1, lampLight, false);
      if (p.kind === 'boat') this.boat = e;
    }
    const tall = swaying(this.device, false);
    for (const t of MAP.thickets) this.place(tallGrass(t).build(this.device), t.x, 0, t.z, 0, 1, tall);
    const beam = lintel(this.device, GATE_WIDTH + 1.6);
    for (const g of GATES) this.place(beam, g.x, 3.85, g.z - GATE_BACK, 0);
    this.campfire();
  }

  private build(shop: PropShop, lampGlow: pc.Mesh, lampLight: pc.Material) {
    const whole = matte();
    whole.update();
    const homes = MAP.props.filter((p) => p.kind === 'house' || p.kind === 'mill');
    homes.forEach((p, i) => {
      const b = MAP.buildings[i];
      const [low, high] = shop.building(p.kind === 'mill' ? 'mill' : 'house', p.variant);
      this.place(low, p.x, -SUNK, p.z, p.turn, 1, whole);
      const parts = [this.place(high, p.x, -SUNK, p.z, p.turn)];
      // A lantern on each side of the door shows from afar where to go in.
      for (const side of [-1.35, 1.35]) {
        const at = outward(b, side, b.hz + (b.round ? 0.05 : 0.2));
        parts.push(this.place(lampGlow, at.x, 1.75, at.z, p.turn, 0.8, lampLight, false));
      }
      if (p.kind === 'mill') parts.push((this.sail = this.place(sails(this.device), p.x, 6.3, p.z + 2.3, 0)));
      this.roofs.set(b, parts);
    });
  }

  /** Takes the roof off the house around this spot, and puts back the one before. */
  uncover(at: { x: number; z: number } | null) {
    const b = at ? buildingAt(MAP, at) : undefined;
    if (b === this.entered) return;
    for (const [home, open] of [[this.entered, false], [b, true]] as const) for (const e of (home && this.roofs.get(home)) ?? []) e.enabled = !open;
    this.entered = b;
  }

  private place(mesh: pc.Mesh, x: number, y: number, z: number, turn = 0, scale = 1, material: pc.Material = this.plain, casts = true) {
    const e = new pc.Entity();
    e.addComponent('render', { meshInstances: [new pc.MeshInstance(mesh, material)], castShadows: casts, receiveShadows: true });
    e.setLocalPosition(x, y, z);
    e.setLocalEulerAngles(0, turn, 0);
    e.setLocalScale(scale, scale, scale);
    this.app.root.addChild(e);
    return e;
  }

  /** One big picture of grass, dirt and mud in small squares, over a mesh with the pond pressed in. */
  private layGround() {
    const n = SIZE * TEXELS;
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = n;
    const context = canvas.getContext('2d')!;
    const image = context.createImageData(n, n);
    const pixels = image.data;
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const x = i / TEXELS - DRAWN;
        const z = j / TEXELS - DRAWN;
        const broad = noise2(x * 0.22, z * 0.22, 1);
        const fine = noise2(x * 1.7, z * 1.7, 2);
        const grain = hash(i, j, 4);
        let c = blend(GRASS[Math.min(4, Math.floor((broad * 0.5 + fine * 0.3 + grain * 0.2) * 4.6))], hex('#808a4a'), smooth((broad - 0.5) * 3) * 0.55);
        const dirt = clamp(Math.max((1.25 - this.path.at(x, z)) * 1.6, (1.05 - this.bare.at(x, z)) * 3) + (grain - 0.5) * 0.7);
        if (dirt > 0.1) c = blend(c, DIRT[Math.min(4, Math.floor((fine * 0.75 + grain * 0.25) * 5))], dirt > 0.55 ? 1 : dirt);
        const wet = this.pond.at(x, z);
        if (wet < 1.2) c = blend(c, MUD, clamp((1.2 - wet) * 4 + (grain - 0.5) * 0.4));
        const o = (j * n + i) * 4;
        pixels[o] = c[0];
        pixels[o + 1] = c[1];
        pixels[o + 2] = c[2];
        pixels[o + 3] = 255;
      }
    }
    context.putImageData(image, 0, 0);
    const texture = new pc.Texture(this.device, {
      width: n, height: n, format: pc.PIXELFORMAT_SRGBA8, mipmaps: true, anisotropy: 8, minFilter: pc.FILTER_LINEAR_MIPMAP_LINEAR,
      magFilter: pc.FILTER_NEAREST, addressU: pc.ADDRESS_CLAMP_TO_EDGE, addressV: pc.ADDRESS_CLAMP_TO_EDGE,
    });
    texture.setSource(canvas);
    const material = new pc.StandardMaterial();
    material.diffuseMap = texture;
    material.specular = new pc.Color(0, 0, 0);
    material.gloss = 0;
    material.update();

    const step = 0.8;
    const cells = SIZE / step;
    const [positions, normals, uvs, indices]: number[][] = [[], [], [], []];
    const height = (x: number, z: number) => groundHeight(this.pond.at(x, z));
    for (let j = 0; j <= cells; j++) {
      for (let i = 0; i <= cells; i++) {
        const x = i * step - DRAWN;
        const z = j * step - DRAWN;
        const normal = new pc.Vec3(height(x - 0.4, z) - height(x + 0.4, z), 0.8, height(x, z - 0.4) - height(x, z + 0.4)).normalize();
        positions.push(x, height(x, z), z);
        normals.push(normal.x, normal.y, normal.z);
        uvs.push(i / cells, j / cells);
      }
    }
    // Only the shore needs small faces. Everywhere else one big face does for a whole block.
    const block = 10;
    const level = (i: number, j: number) => {
      for (let b = j; b <= j + block; b++) for (let a = i; a <= i + block; a++) if (normals[(b * (cells + 1) + a) * 3 + 1] < 1) return false;
      return true;
    };
    for (let j = 0; j < cells; j += block) {
      for (let i = 0; i < cells; i += block) {
        const size = level(i, j) ? block : 1;
        for (let b = j; b < j + block; b += size) {
          for (let a = i; a < i + block; a += size) {
            const near = b * (cells + 1) + a;
            const far = near + size * (cells + 1);
            indices.push(near, far, near + size, near + size, far, far + size);
          }
        }
      }
    }
    const mesh = new pc.Mesh(this.device);
    mesh.setPositions(positions);
    mesh.setNormals(normals);
    mesh.setUvs(0, uvs);
    mesh.setIndices(indices);
    mesh.update();
    this.place(mesh, 0, 0, 0, 0, 1, material, false);
  }

  private fillPond() {
    const m = new pc.StandardMaterial();
    m.diffuse = new pc.Color(0.1, 0.2, 0.24);
    m.specular = new pc.Color(0.5, 0.55, 0.58);
    m.gloss = 0.7;
    m.opacity = 0.84;
    m.blendType = pc.BLEND_NORMAL;
    m.depthWrite = false;
    m.update();
    const [a, b] = [POND.rx * 1.2, POND.rz * 1.2];
    const surface = new MeshBuilder();
    surface.quad([-a, 0, b], [a, 0, b], [a, 0, -b], [-a, 0, -b], [0, 1, 0], [255, 255, 255]);
    this.place(surface.build(this.device), POND.x, -0.3, POND.z, 0, 1, m, false);
  }

  private campfire() {
    const v = new Voxels(14, 5, 14);
    for (let i = 0; i < 14; i++) {
      const x = Math.floor(6.5 + Math.cos(i * 0.449) * 5.4);
      const z = Math.floor(6.5 + Math.sin(i * 0.449) * 5.4);
      v.fill(x, 0, z, x + 2, 2 + (i % 3 > 0 ? 1 : 0), z + 2, (a, b, c) => shade(hex('#8f897b'), 0.8 + hash(a, b, c) * 0.4));
    }
    for (let i = 0; i < 10; i++) {
      v.set(2 + i, 1, 6, hex('#3a241a'));
      v.set(6, 2, 2 + i, hex('#2e1d16'));
    }
    this.place(v.build(this.device, VOXEL), FIRE.x, 0, FIRE.z);
  }

  /** Keeps grass around the camera. At most one new patch per frame, so walking stays smooth. */
  growAround(x: number, z: number, all = false) {
    for (const [key, e] of this.patches) {
      const [i, j] = key.split(',').map(Number);
      if (distance((i + 0.5) * PATCH, (j + 0.5) * PATCH, x, z) <= PATCH_FAR) continue;
      e?.render?.meshInstances.forEach((m) => m.mesh?.destroy());
      e?.destroy();
      this.patches.delete(key);
    }
    const reach = Math.ceil(PATCH_NEAR / PATCH);
    const [ci, cj] = [Math.floor(x / PATCH), Math.floor(z / PATCH)];
    const wanted: { key: string; i: number; j: number; d: number }[] = [];
    for (let i = ci - reach; i <= ci + reach; i++) {
      for (let j = cj - reach; j <= cj + reach; j++) {
        const d = distance((i + 0.5) * PATCH, (j + 0.5) * PATCH, x, z);
        if (d <= PATCH_NEAR && !this.patches.has(`${i},${j}`)) wanted.push({ key: `${i},${j}`, i, j, d });
      }
    }
    wanted.sort((a, b) => a.d - b.d);
    for (const w of all ? wanted : wanted.slice(0, 1)) this.patches.set(w.key, this.growPatch(w.i, w.j));
  }

  private free(x: number, z: number) {
    if (this.pond.at(x, z) <= 1.22 || buildingAt(MAP, { x, z })) return false;
    return !MAP.near(x, z).some((s) => distance(x, z, s.x, s.z) < (s.box ? Math.min(s.box.hx, s.box.hz) + 0.4 : s.r * 0.8));
  }

  /** Grass, flowers, clover and the cobbles of the paths in one square of the map. */
  private growPatch(i: number, j: number): pc.Entity | null {
    const [x0, z0] = [i * PATCH, j * PATCH];
    if (Math.abs(x0) > DRAWN || Math.abs(z0) > DRAWN) return null;
    const grass = new MeshBuilder();
    const seed = (n: number, k: number) => hash(i * 131 + n, j * 17 + k, 9);
    const wild = (x: number, z: number, gap: number, bare: number) => this.path.at(x, z) >= gap && this.bare.at(x, z) >= bare && this.free(x, z);
    for (let n = 0; n < 128; n++) {
      const [x, z] = [x0 + seed(n, 1) * PATCH, z0 + seed(n, 2) * PATCH];
      const thick = noise2(x * 0.28, z * 0.28, 21);
      if (thick < 0.36 || !wild(x, z, 1.15, 1.02)) continue;
      const dry = noise2(x * 0.13, z * 0.13, 31);
      const tall = thick > 0.56;
      for (let b = 0; b < (tall ? 17 : 8); b++) {
        const a = seed(n, b + 20) * 6.28;
        const r = seed(n, b + 40) * 0.42;
        const h = (tall ? 0.26 : 0.13) + seed(n, b + 60) * (tall ? 0.3 : 0.15);
        const root = blend(hex('#344b27'), hex('#4c5729'), dry);
        const tip = blend(hex('#728a44'), hex('#a9a258'), dry * 0.8 + seed(n, b + 80) * 0.3);
        blade(grass, x + Math.cos(a) * r, z + Math.sin(a) * r, h, 0.017 + seed(n, b + 100) * 0.011, root, tip);
      }
    }
    for (let n = 0; n < 82; n++) {
      const [x, z] = [x0 + seed(n, 3) * PATCH, z0 + seed(n, 4) * PATCH];
      if (noise2(x * 0.2, z * 0.2, 44) >= 0.52 && wild(x, z, 1.1, 1.05)) flower(grass, x, z, 0.2 + seed(n, 5) * 0.22, seed(n, 6));
    }
    for (let n = 0; n < 4; n++) {
      const [x, z] = [x0 + seed(n, 7) * PATCH, z0 + seed(n, 8) * PATCH];
      if (seed(n, 9) < 0.85 && wild(x, z, 1.3, 1.1)) clover(grass, x, z, seed(n, 10));
    }
    const stones = new MeshBuilder();
    for (let n = 0; n < 1600; n++) {
      const [x, z] = [x0 + seed(n, 11) * PATCH, z0 + seed(n, 12) * PATCH];
      const off = this.path.at(x, z);
      if (off > 0.85 || this.pond.at(x, z) < 1.25 || (off > 0.45 && seed(n, 13) > 0.35)) continue;
      cobble(stones, x, z, seed(n, 14), seed(n, 15), seed(n, 16), seed(n, 17));
    }
    const e = new pc.Entity();
    const parts = [[grass, this.wavy], [stones, this.plain]] as const;
    const meshInstances = parts.filter(([b]) => b.indices.length).map(([b, m]) => new pc.MeshInstance(b.build(this.device), m));
    if (!meshInstances.length) return null;
    e.addComponent('render', { meshInstances, castShadows: false, receiveShadows: true });
    this.app.root.addChild(e);
    return e;
  }

  tick(dt: number, time: number) {
    this.sail.rotateLocal(0, 0, -dt * 22);
    this.boat?.setLocalEulerAngles(Math.sin(time * 0.9) * 2, 28, Math.sin(time * 1.2) * 3);
  }
}

/** Middle of the village square. */
export const FIRE = { x: -1.2, z: 0.6 };

const UP: Vec = [0, 0.93, 0.36];
type Color = ReturnType<typeof hex>;

function blade(out: MeshBuilder, x: number, z: number, h: number, w: number, root: Color, tip: Color) {
  out.quad([x - w, 0, z + w], [x + w, 0, z + w], [x + w, h, z + w], [x - w, h, z + w], UP, root);
  out.tip(tip);
  out.quad([x - w, 0, z - w], [x - w, 0, z + w], [x - w, h, z + w], [x - w, h, z - w], [-0.5, 0.8, 0.2], root);
  out.tip(tip);
  out.quad([x - w, h, z + w], [x + w, h, z + w], [x + w, h, z - w], [x - w, h, z - w], [0, 1, 0], tip);
}

/** Grass to the shoulders, dense enough to hide in, lower towards its edge. */
function tallGrass(t: Thicket) {
  const out = new MeshBuilder();
  const seed = (n: number, k: number) => hash(n, k, Math.floor(t.x * 13 + t.z * 7));
  const n = Math.round(t.rx * t.rz * 105);
  for (let i = 0; i < n; i++) {
    const a = seed(i, 1) * 6.283;
    const r = Math.sqrt(seed(i, 2));
    const [lx, lz] = [Math.cos(a) * r * t.rx, Math.sin(a) * r * t.rz];
    const x = lx * t.cos + lz * t.sin;
    const z = -lx * t.sin + lz * t.cos;
    const h = (r > 0.86 ? 0.55 : 0.95) + seed(i, 3) * (r > 0.86 ? 0.35 : 0.42);
    const dry = seed(i, 4);
    const tip = dry > 0.88 ? hex('#d3c477') : blend(hex('#6f9a3c'), hex('#a3b04f'), seed(i, 5));
    blade(out, x, z, h, 0.026 + seed(i, 6) * 0.022, blend(hex('#1e3a1c'), hex('#2c4a22'), seed(i, 7)), tip);
    if (dry > 0.93) out.quad([x - 0.05, h, z + 0.05], [x + 0.05, h, z + 0.05], [x + 0.05, h + 0.16, z + 0.05], [x - 0.05, h + 0.16, z + 0.05], UP, hex('#b8934a'));
  }
  return out;
}

function flower(out: MeshBuilder, x: number, z: number, h: number, pick: number) {
  const color = hex(pick < 0.62 ? '#cfcb78' : pick < 0.86 ? '#dfddcf' : '#5576bd');
  const w = 0.042;
  blade(out, x, z, h, 0.018, hex('#3f6a2c'), hex('#5f8a3a'));
  out.quad([x - w, h, z + w], [x + w, h, z + w], [x + w, h + 0.1, z + w], [x - w, h + 0.1, z + w], UP, shade(color, 0.85));
  out.quad([x - w, h + 0.1, z + w], [x + w, h + 0.1, z + w], [x + w, h + 0.1, z - w], [x - w, h + 0.1, z - w], [0, 1, 0], color);
  out.quad([x - w, h, z - w], [x - w, h, z + w], [x - w, h + 0.1, z + w], [x - w, h + 0.1, z - w], [-1, 0, 0], shade(color, 0.9));
}

function clover(out: MeshBuilder, x: number, z: number, seed: number) {
  for (let k = 0; k < 46; k++) {
    const a = hash(seed * 99, k, 6) * 6.28;
    const r = Math.sqrt(hash(seed * 99, k, 7)) * 0.62;
    const [px, pz] = [x + Math.cos(a) * r, z + Math.sin(a) * r];
    const h = 0.13 + hash(seed * 99, k, 8) * 0.12;
    const w = 0.05 + hash(seed * 99, k, 9) * 0.03;
    out.quad([px - w, h, pz + w], [px + w, h, pz + w], [px + w, h + 0.02, pz - w], [px - w, h + 0.02, pz - w], [0, 1, 0.1], blend(hex('#5d8248'), hex('#b3c27a'), hash(seed * 99, k, 10) * 0.9));
  }
}

function cobble(out: MeshBuilder, x: number, z: number, a: number, b: number, c: number, tone: number) {
  const [w, d, h] = [0.07 + a * 0.11, 0.06 + b * 0.07, 0.03 + c * 0.09];
  const color = blend(hex('#393633'), hex('#66615a'), tone * 0.9);
  out.quad([x - w, 0, z + d], [x + w, 0, z + d], [x + w, h, z + d], [x - w, h, z + d], [0, 0, 1], shade(color, 0.7));
  out.quad([x - w, h, z + d], [x + w, h, z + d], [x + w, h, z - d], [x - w, h, z - d], [0, 1, 0], color);
  out.quad([x - w, 0, z - d], [x - w, 0, z + d], [x - w, h, z + d], [x - w, h, z - d], [-1, 0, 0], shade(color, 0.8));
  out.quad([x + w, 0, z + d], [x + w, 0, z - d], [x + w, h, z - d], [x + w, h, z + d], [1, 0, 0], shade(color, 0.7));
}
