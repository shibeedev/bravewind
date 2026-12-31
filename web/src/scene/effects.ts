import * as pc from 'playcanvas';
import { hash, lerp, smooth, type PropKind } from '@arena/shared';
import { MAP } from '@arena/shared';
import { glowing } from './materials.ts';
import { MeshBuilder, type Vec } from './mesh.ts';
import { Cubes, Sheets, Stains, light, random as R, veil, type CubeOptions, type Softness, type Tint } from './particles.ts';
import type { Stage } from './stage.ts';

const NOTHING: Tint = [0, 0, 0, 0];

function cubeMesh(device: pc.GraphicsDevice) {
  const out = new MeshBuilder();
  const sides: [Vec, Vec, Vec][] = [
    [[1, 0, 0], [0, 1, 0], [0, 0, 1]], [[-1, 0, 0], [0, 0, 1], [0, 1, 0]], [[0, 1, 0], [0, 0, 1], [1, 0, 0]],
    [[0, -1, 0], [1, 0, 0], [0, 0, 1]], [[0, 0, 1], [1, 0, 0], [0, 1, 0]], [[0, 0, -1], [0, 1, 0], [1, 0, 0]],
  ];
  for (const [n, u, v] of sides) {
    const at = (i: number, j: number) => [0, 1, 2].map((k) => (n[k] + u[k] * i + v[k] * j) / 2) as Vec;
    out.quad(at(-1, -1), at(1, -1), at(1, 1), at(-1, 1), n, [255, 255, 255]);
  }
  return out.build(device);
}

/** A round gradient: the soft edge of every glow. */
function softTexture(device: pc.GraphicsDevice) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const context = canvas.getContext('2d')!;
  const gradient = context.createRadialGradient(32, 32, 0, 32, 32, 32);
  for (const [at, a] of [[0, 1], [0.35, 0.55], [0.7, 0.14], [1, 0]]) gradient.addColorStop(at, `rgba(255,255,255,${a})`);
  context.fillStyle = '#000';
  context.fillRect(0, 0, 64, 64);
  context.fillStyle = gradient;
  context.fillRect(0, 0, 64, 64);
  const texture = new pc.Texture(device, {
    width: 64, height: 64, format: pc.PIXELFORMAT_RGBA8, mipmaps: false, minFilter: pc.FILTER_LINEAR, magFilter: pc.FILTER_LINEAR,
    addressU: pc.ADDRESS_CLAMP_TO_EDGE, addressV: pc.ADDRESS_CLAMP_TO_EDGE,
  });
  texture.setSource(canvas);
  return texture;
}

function sheetMaterial(texture: pc.Texture, strength: number | null) {
  const m = new pc.StandardMaterial();
  m.useLighting = false;
  m.useFog = false;
  m.diffuse = new pc.Color(0, 0, 0);
  m.emissive = new pc.Color(1, 1, 1);
  m.emissiveVertexColor = true;
  m.depthWrite = false;
  m.cull = pc.CULLFACE_NONE;
  if (strength === null) {
    m.opacityMap = texture;
    m.opacityMapChannel = 'r';
    m.opacityVertexColor = true;
    m.opacityVertexColorChannel = 'a';
    m.blendType = pc.BLEND_NORMAL;
  } else {
    m.emissiveMap = texture;
    m.emissiveIntensity = strength;
    m.blendType = pc.BLEND_ADDITIVE;
  }
  m.update();
  return m;
}

const lit = (color: string) => {
  const m = new pc.StandardMaterial();
  m.diffuse = new pc.Color().fromString(color);
  m.specular = new pc.Color(0, 0, 0);
  m.gloss = 0;
  m.update();
  return m;
};

const SOLID: CubeOptions = { shadow: true };
const RISING: CubeOptions = { gravity: -3.2, drag: 1.5, bounce: -1 };
/** Every kind of cube: material, how many at once, and how they fly. */
const KINDS = {
  white: [() => glowing('#fff8e6', 7), 700, { gravity: 1.5, drag: 3.4, bounce: 0.1 }],
  cream: [() => glowing('#ffe59a', 3.6), 1100, { gravity: 2.2, drag: 3, bounce: 0.2 }],
  yellow: [() => glowing('#ffc030', 1.7), 700, { gravity: 5, drag: 1.2, bounce: 0.4 }],
  ember: [() => glowing('#ff7414', 1.35), 500, { gravity: 6, drag: 0.9, bounce: 0.45 }],
  red: [() => glowing('#ff1c2c', 1.5), 300, { gravity: 1, drag: 3 }],
  flame: [() => glowing('#ff8418', 1.25), 600, RISING],
  flameBright: [() => glowing('#ffcf4a', 1.5), 500, RISING],
  cyan: [() => glowing('#1cc8ff', 1.7), 600, { gravity: 1, drag: 2 }],
  blue: [() => glowing('#2558ff', 2.6), 400, { gravity: 1, drag: 2 }],
  violet: [() => glowing('#8a3dff', 2), 500, { gravity: -0.4, drag: 2.2, bounce: -1 }],
  green: [() => glowing('#1fe838', 1.5), 600, { gravity: -0.6, drag: 1.6, bounce: -1 }],
  gold: [() => glowing('#ffd76a', 2.4), 400, { gravity: -1.2, drag: 1.8, bounce: -1 }],
  spark: [() => glowing('#eaffee', 9), 500, { gravity: 7, drag: 1.6, bounce: 0.5 }],
  cloth: [() => lit('#c0923f'), 400, SOLID],
  skin: [() => lit('#8d8fa6'), 400, SOLID],
  flesh: [() => lit('#8d9678'), 500, { shadow: true, gravity: 11 }],
  plum: [() => lit('#5c4162'), 400, SOLID],
  fur: [() => lit('#7a6840'), 400, SOLID],
  coat: [() => lit('#33415f'), 300, SOLID],
  wood: [() => lit('#6d4127'), 500, SOLID],
  roof: [() => lit('#c05632'), 500, SOLID],
  plaster: [() => lit('#bdb7a6'), 500, SOLID],
  stone: [() => lit('#aaa386'), 500, SOLID],
  leaf: [() => lit('#6f9236'), 600, { gravity: 1.7, drag: 2.4, bounce: 0 }],
  dirt: [() => lit('#6e552c'), 600, { gravity: 12 }],
  smoke: [() => lit('#8d8b86'), 400, { gravity: -0.9, drag: 1.3, bounce: -1, grow: 1.4 }],
  ash: [() => lit('#3c3836'), 300, { gravity: -1.1, drag: 1.2, bounce: -1, grow: 1.2 }],
  dust: [() => lit('#8f7f5e'), 400, { gravity: -0.25, drag: 2.6, bounce: -1, grow: 0.45 }],
} satisfies Record<string, [() => pc.Material, number, CubeOptions]>;
export type CubeKind = keyof typeof KINDS;

/** What flies off when a blast is near a thing of the map. */
const CHIPS: Partial<Record<PropKind, CubeKind[]>> = {
  house: ['roof', 'wood', 'plaster'], mill: ['roof', 'wood', 'plaster'], tree: ['leaf', 'leaf', 'wood'], fir: ['leaf', 'leaf', 'wood'], bush: ['leaf'],
  rock: ['stone'], pillar: ['stone'], fence: ['wood'], barrel: ['wood'], logs: ['wood'],
};

interface Job {
  t: number;
  lasts: number;
  each: (t: number, dt: number) => void;
  end?: () => void;
}
export interface Trail {
  /** One point for a ribbon, two for the sweep of a blade. */
  at: () => Vec | [Vec, Vec];
  /** Middle of the sweep. */
  around?: () => Vec;
  width: number;
  color: Vec;
  hot: boolean;
  life: number;
  on: boolean;
  points: { t: number; at: Vec | [Vec, Vec] }[];
}

/** All effects of the game. They only show what the server reported and never decide anything. */
export class Effects {
  readonly white = glowing('#fff4e2', 2.2);
  readonly hot: Sheets;
  readonly glow: Sheets;
  readonly mist: Sheets;
  private readonly stage: Stage;
  private readonly cubes: Record<CubeKind, Cubes>;
  private readonly blood: Stains;
  private readonly burns: Stains;
  private readonly bloodDrops: Cubes;
  private readonly lamps: { e: pc.Entity; left: number; lasts: number; strength: number }[] = [];
  private jobs: Job[] = [];
  private trails: Trail[] = [];
  /** Directions of the fixed camera, for quads that face it. */
  private readonly right: Vec;
  private readonly up: Vec;
  private readonly away: Vec;

  constructor(stage: Stage) {
    this.stage = stage;
    const { app, device, camera } = stage;
    const cube = cubeMesh(device);
    this.cubes = Object.fromEntries(
      Object.entries(KINDS).map(([kind, [material, max, options]]) => [kind, new Cubes(app, cube, material(), max, options)]),
    ) as Record<CubeKind, Cubes>;
    this.blood = new Stains(new Cubes(app, cube, lit('#8c0f15'), 1400), 1400);
    this.burns = new Stains(new Cubes(app, cube, lit('#1d1814'), 700), 700);
    this.bloodDrops = new Cubes(app, cube, lit('#a3131a'), 700, { gravity: 13, drag: 0.4, settle: (x, z, s) => this.blood.add(x, z, s * R(1.1, 1.9)) });
    const soft = softTexture(device);
    this.hot = new Sheets(app, sheetMaterial(soft, 9), 1600);
    this.glow = new Sheets(app, sheetMaterial(soft, 1.6), 1400);
    this.mist = new Sheets(app, sheetMaterial(soft, null), 500);
    for (let i = 0; i < 6; i++) {
      const e = new pc.Entity();
      e.addComponent('light', { type: 'omni', range: 9, intensity: 0, falloffMode: pc.LIGHTFALLOFF_LINEAR, castShadows: false });
      e.enabled = false;
      app.root.addChild(e);
      this.lamps.push({ e, left: 0, lasts: 1, strength: 0 });
    }
    this.right = [camera.right.x, camera.right.y, camera.right.z];
    this.up = [camera.up.x, camera.up.y, camera.up.z];
    this.away = [camera.forward.x, camera.forward.y, camera.forward.z];
  }

  /** Draws one tiny piece of everything, so the first real blast does not stutter while shaders compile. */
  warmUp() {
    const { x, z } = this.stage.center;
    for (const c of [...Object.values(this.cubes), this.bloodDrops]) c.add(x, 0.5, z, 0, 0, 0, 0.002, 0.6);
    this.blood.add(x, z, 0.002);
    this.burns.add(x, z, 0.002);
    this.run(0.6, () => {
      for (const s of [this.hot, this.glow, this.mist]) this.billboard(s, x, 0.5, z, 0.01, NOTHING);
    });
    this.lamp(x, 1, z, [1, 1, 1], 0.01, 1, 0.5);
  }

  cleanGround() {
    for (const marks of [this.blood, this.burns, this.bloodDrops]) marks.clear();
  }

  // ---- building blocks

  run(lasts: number, each: (t: number, dt: number) => void, end?: () => void) {
    this.jobs.push({ t: 0, lasts, each, end });
  }
  get time() {
    return this.stage.time;
  }
  shake(strength: number, x: number, z: number) {
    const far = Math.hypot(x - this.stage.center.x, z - this.stage.center.z);
    this.stage.shake = Math.max(this.stage.shake, strength * Math.max(0, 1 - far / 16));
  }

  /** A short light. Only six burn at once, the weakest gives way. */
  lamp(x: number, y: number, z: number, color: Vec, strength: number, range: number, lasts: number) {
    const l = this.lamps.reduce((a, b) => (b.left / b.lasts < a.left / a.lasts ? b : a));
    l.e.setPosition(x, y, z);
    l.e.light!.color = new pc.Color(...color);
    l.e.light!.range = range;
    Object.assign(l, { left: lasts, lasts, strength });
    l.e.enabled = true;
  }

  billboard(to: Sheets, x: number, y: number, z: number, size: number, c: Tint) {
    const { right: r, up: u } = this;
    const at = (i: number, j: number): Vec => [x + (r[0] * i + u[0] * j) * size, y + (r[1] * i + u[1] * j) * size, z + (r[2] * i + u[2] * j) * size];
    to.quad(at(-1, -1), at(1, -1), at(1, 1), at(-1, 1), c, c, c, c, 'round');
  }
  flat(to: Sheets, x: number, y: number, z: number, size: number, c: Tint) {
    to.quad([x - size, y, z + size], [x + size, y, z + size], [x + size, y, z - size], [x - size, y, z - size], c, c, c, c, 'round');
  }
  line(to: Sheets, a: Vec, b: Vec, wa: number, wb: number, ca: Tint, cb: Tint, soft: Softness = 'hard') {
    const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const f = this.away;
    const s = [d[1] * f[2] - d[2] * f[1], d[2] * f[0] - d[0] * f[2], d[0] * f[1] - d[1] * f[0]];
    const l = Math.hypot(...s) || 1;
    const side = (p: Vec, w: number): Vec => [p[0] + (s[0] / l) * w, p[1] + (s[1] / l) * w, p[2] + (s[2] / l) * w];
    to.quad(side(a, -wa), side(a, wa), side(b, wb), side(b, -wb), ca, ca, cb, cb, soft);
  }
  /** A ring on the ground. */
  circle(to: Sheets, x: number, z: number, r: number, width: number, outer: Tint, inner: Tint, y = 0.09, parts = 48) {
    for (let i = 0; i < parts; i++) {
      const at = (k: number, d: number): Vec => [x + Math.cos((k / parts) * 6.2832) * d, y, z + Math.sin((k / parts) * 6.2832) * d];
      to.quad(at(i, r), at(i + 1, r), at(i + 1, r - width), at(i, r - width), outer, outer, inner, inner);
    }
  }

  cube(kind: CubeKind, x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number, life: number) {
    this.cubes[kind].add(x, y, z, vx, vy, vz, size, life);
  }
  burst(kind: CubeKind, n: number, x: number, y: number, z: number, speed: number, up: number, size: [number, number], life: [number, number], r = 0.1) {
    for (let i = 0; i < n; i++) {
      const a = R(6.283);
      const e = Math.acos(R(-1, 1));
      const v = speed * R(0.45, 1);
      const d = [Math.sin(e) * Math.cos(a), Math.cos(e), Math.sin(e) * Math.sin(a)];
      this.cube(kind, x + d[0] * r, Math.max(0.05, y + d[1] * r), z + d[2] * r, d[0] * v, d[1] * v + up, d[2] * v, R(...size), R(...life));
    }
  }
  private spray(cubes: Cubes, n: number, x: number, y: number, z: number, a: number, spread: number, speed: [number, number], up: number, size: [number, number], life: [number, number]) {
    for (let i = 0; i < n; i++) {
      const b = a + R(-spread, spread);
      const v = R(...speed);
      cubes.add(x + R(-0.12, 0.12), y + R(-0.2, 0.2), z + R(-0.12, 0.12), Math.sin(b) * v, R(0.3, 1) * up, Math.cos(b) * v, R(...size), R(...life));
    }
  }
  private stain(on: Stains, x: number, z: number, n: number, r: number, size: [number, number]) {
    for (let i = 0; i < n; i++) {
      const a = R(6.28);
      const d = Math.sqrt(R()) * r;
      on.add(x + Math.cos(a) * d, z + Math.sin(a) * d, R(...size));
    }
  }

  /** Dark marks that stay on the ground. */
  scorch(x: number, z: number, n: number, r: number, size: [number, number]) {
    this.stain(this.burns, x, z, n, r, size);
  }

  trail(t: Pick<Trail, 'at' | 'width' | 'color'> & Partial<Trail>): Trail {
    const trail: Trail = { hot: false, life: 0.35, on: true, points: [], ...t };
    this.trails.push(trail);
    return trail;
  }

  /** Splinters from houses, trees and rocks near a blast. Nothing ever breaks down. */
  chips(x: number, z: number, r: number, much: number) {
    for (const p of MAP.props) {
      const kinds = CHIPS[p.kind];
      const d = Math.hypot(p.x - x, p.z - z);
      if (!kinds || d > r + 3) continue;
      const own = p.kind === 'house' || p.kind === 'mill' ? 3 : 1.2;
      if (d > r + own) continue;
      const a = Math.atan2(x - p.x, z - p.z);
      const edge = Math.min(own * 0.8, d);
      const n = p.kind === 'house' ? 60 : p.kind === 'tree' ? 36 : 22;
      for (const kind of kinds) {
        this.spray(this.cubes[kind], Math.floor((n * much) / kinds.length), p.x + Math.sin(a) * edge, 1.4, p.z + Math.cos(a) * edge, a, 1, [1.5, 5.5], 5.5, [0.08, 0.22], [0.9, 2.2]);
      }
    }
  }

  // ---- what happens in the game

  bleed(x: number, y: number, z: number, a: number, strong = false) {
    this.spray(this.bloodDrops, strong ? 26 : 13, x, y, z, a, 0.7, [1.5, 5], 3.4, [0.05, 0.12], [0.8, 1.4]);
  }
  sparks(x: number, y: number, z: number) {
    this.burst('spark', 9, x, y, z, 5, 1, [0.03, 0.07], [0.12, 0.3]);
  }
  /** A body falls apart. */
  death(kind: CubeKind, x: number, z: number, much = 1) {
    this.burst(kind, 26 * much, x, 1, z, 4.5, 3, [0.07, 0.17], [0.9, 1.8], 0.3);
    this.burst('skin', 8 * much, x, 1.4, z, 4, 3.4, [0.07, 0.14], [1, 1.8], 0.2);
    this.stain(this.blood, x, z, 46, 1, [0.08, 0.2]);
  }
  dust(x: number, z: number, n = 12) {
    this.burst('dust', n, x, 0.2, z, 2.4, 0.9, [0.14, 0.3], [0.4, 0.9], 0.4);
  }

  explode(x: number, z: number, r: number) {
    const s = r / 3.4;
    const y = 0.6 * s;
    this.shake(0.5 * s, x, z);
    this.lamp(x, 1.6, z, [1, 0.78, 0.45], 4.2 * s, 11 * s, 0.75);
    for (let i = 0; i < 520 * s; i++) {
      const a = R(6.283);
      const c = R(-0.35, 1);
      const b = Math.sqrt(1 - c * c);
      const v = R(2.6, 7.5) * s;
      const d = R(0.5, 1.2) * s;
      this.cube(i % 5 < 2 ? 'white' : 'cream', x + b * Math.cos(a) * d, Math.max(0.08, y + c * d), z + b * Math.sin(a) * d, b * Math.cos(a) * v, c * v + 0.6, b * Math.sin(a) * v, R(0.07, 0.17) * s, R(0.3, 1));
    }
    this.burst('yellow', 70 * s, x, y, z, 7 * s, 3.5, [0.05, 0.1], [0.4, 1.1], 0.8 * s);
    this.burst('ember', 26 * s, x, y, z, 6.5 * s, 4, [0.12, 0.24], [0.8, 1.7], 0.7 * s);
    this.burst('dirt', 60 * s, x, 0.2, z, 5 * s, 5, [0.06, 0.16], [0.6, 1.2], 0.5 * s);
    this.stain(this.burns, x, z, 90 * s, 1.6 * s, [0.1, 0.24]);
    this.chips(x, z, 2.6 * s, 0.9);
    this.run(0.85, (t) => {
      const f = 1 - t / 0.85;
      if (t < 0.25) this.billboard(this.hot, x, y, z, 2.7 * s, light(1, 0.8, 0.5, 0.2));
      this.billboard(this.glow, x, y, z, 3.8 * s, light(1, 0.62, 0.28, 0.6 * f * f));
      this.flat(this.glow, x, 0.12, z, 5 * s, light(1, 0.6, 0.25, 0.3 * f * f));
    });
    this.run(0.2, () => {}, () => {
      this.burst('smoke', 26 * s, x, y + 0.3, z, 2.2 * s, 1.4, [0.16, 0.3], [0.8, 1.7], 0.9 * s);
      this.burst('ash', 12 * s, x, y, z, 1.8 * s, 1.8, [0.14, 0.26], [0.7, 1.4], 0.7 * s);
    });
  }

  /** A fireball lands and leaves a small fire. */
  fireBlast(x: number, z: number) {
    this.burst('white', 40, x, 1, z, 5, 1, [0.06, 0.14], [0.2, 0.5], 0.3);
    this.burst('yellow', 50, x, 1, z, 5.5, 2.4, [0.05, 0.12], [0.4, 0.9], 0.3);
    this.burst('ember', 22, x, 1, z, 4.5, 3, [0.08, 0.18], [0.6, 1.3], 0.3);
    this.burst('ash', 10, x, 1, z, 1.6, 1.5, [0.14, 0.28], [0.7, 1.3], 0.3);
    this.lamp(x, 1.2, z, [1, 0.6, 0.25], 6, 8, 0.5);
    this.shake(0.25, x, z);
    this.chips(x, z, 0.8, 0.6);
    this.stain(this.burns, x, z, 50, 0.8, [0.08, 0.2]);
    this.fire(x, z, 2.6, 0.8);
  }

  orbBlast(x: number, z: number) {
    this.burst('cyan', 22, x, 1, z, 4, 1, [0.05, 0.12], [0.25, 0.6]);
    this.lamp(x, 1, z, [0.3, 0.9, 1], 2, 4.5, 0.3);
    this.run(0.22, (t) => this.flat(this.glow, x, 0.12, z, 1 + t * 3, light(0.25, 0.8, 1, 0.7 * (1 - t / 0.22))));
  }

  /** Flames that burn for a while, or for ever. */
  fire(x: number, z: number, lasts: number, size: number) {
    let lampIn = 0;
    this.run(lasts, (t, dt) => {
      const f = Math.min(1, (lasts - t) / 0.8);
      for (let n = dt * 58 * size * f; n > 0; n--) {
        if (R() >= n) continue;
        const a = R(6.28);
        const r = Math.sqrt(R()) * 0.42 * size;
        const [cx, cz] = [Math.cos(a) * r, Math.sin(a) * r];
        this.cube(R() < 0.42 ? 'flameBright' : 'flame', x + cx, R(0.15, 0.35), z + cz, R(-0.3, 0.3) - cx * 0.8, R(0.8, 1.9) * size, R(-0.3, 0.3) - cz * 0.8, R(0.08, 0.19), R(0.3, 0.75));
      }
      if (R() < dt * 5 * f) this.cube('ash', x, 1.1 * size, z, R(-0.2, 0.2), R(0.6, 1), R(-0.2, 0.2), R(0.1, 0.2), R(0.8, 1.6));
      const k = 0.8 + 0.2 * Math.sin(this.stage.time * 13 + x) + 0.1 * Math.sin(this.stage.time * 29);
      this.billboard(this.glow, x, 0.6 * size, z, 1.5 * size, light(1, 0.55, 0.18, 0.55 * f * k));
      this.flat(this.glow, x, 0.1, z, 2.6 * size, light(1, 0.5, 0.16, 0.32 * f * k));
      lampIn -= dt;
      if (lampIn < 0 && lasts !== Infinity) {
        lampIn = 0.12;
        this.lamp(x, 1.1, z, [1, 0.55, 0.2], 3 * k * f, 6, 0.2);
      }
    });
  }

  /** A burning unit. */
  burning(x: number, z: number, dt: number) {
    if (R() < dt * 26) this.cube(R() < 0.4 ? 'flameBright' : 'flame', x + R(-0.3, 0.3), R(0.3, 1.5), z + R(-0.3, 0.3), 0, R(0.6, 1.4), 0, R(0.07, 0.15), R(0.25, 0.5));
  }

  bloaterBurst(x: number, z: number, r: number) {
    const s = r / 2.9;
    this.shake(0.42 * s, x, z);
    this.lamp(x, 1.4, z, [0.6, 1, 0.35], 3.4, 8 * s, 0.6);
    this.burst('flesh', 110 * s, x, 1.1, z, 7 * s, 3.6, [0.09, 0.24], [0.9, 1.9], 0.7);
    this.burst('plum', 50 * s, x, 1.1, z, 6.5 * s, 3.4, [0.07, 0.17], [0.8, 1.7], 0.6);
    this.burst('yellow', 60 * s, x, 1.1, z, 6.5 * s, 3, [0.05, 0.12], [0.4, 1], 0.6);
    this.burst('green', 60 * s, x, 1.1, z, 5 * s, 2, [0.06, 0.14], [0.5, 1.2], 0.7);
    this.burst('smoke', 14 * s, x, 1.1, z, 2, 1.2, [0.2, 0.34], [0.7, 1.3], 0.8);
    this.stain(this.blood, x, z, 90, 2.1 * s, [0.08, 0.24]);
    this.chips(x, z, 2, 0.5);
    this.run(0.3, (t) => {
      const f = 1 - t / 0.3;
      this.billboard(this.hot, x, 1.1, z, (1.5 + t * 5) * s, light(0.75, 1, 0.4, 0.22 * f));
      this.billboard(this.glow, x, 1.1, z, 3.4 * s, light(0.5, 1, 0.25, 0.7 * f));
      this.flat(this.glow, x, 0.12, z, 4.4 * s, light(0.4, 1, 0.2, 0.4 * f));
    });
  }

  /** A bolt from the sky into one spot. */
  bolt(x: number, z: number) {
    const top: Vec = [x + R(-1.5, 1.5), 9, z - 2 + R(-1, 1)];
    const path = (a: Vec, b: Vec, n: number, bend: number): Vec[] =>
      Array.from({ length: n + 1 }, (_, i): Vec => {
        const t = i / n;
        const k = i === 0 || i === n ? 0 : bend;
        return [lerp(a[0], b[0], t) + R(-k, k), lerp(a[1], b[1], t) + R(-k, k) * 0.5, lerp(a[2], b[2], t) + R(-k, k)];
      });
    let main: Vec[] = [];
    let twigs: Vec[][] = [];
    let next = 0;
    this.shake(0.18, x, z);
    this.lamp(x, 1.4, z, [0.8, 1, 0.92], 5, 8, 0.35);
    this.burst('spark', 26, x, 0.4, z, 6, 2.5, [0.03, 0.08], [0.2, 0.6]);
    this.stain(this.burns, x, z, 14, 0.5, [0.08, 0.18]);
    this.run(0.32, (t, dt) => {
      next -= dt;
      if (next <= 0) {
        next = 0.05;
        main = path(top, [x, 0.1, z], 12, 0.35);
        twigs = Array.from({ length: 8 }, () => {
          const a = R(6.28);
          const l = R(0.5, 1.5);
          return path([x, 0.15, z], [x + Math.cos(a) * l, R(0.05, 0.5), z + Math.sin(a) * l], 3, 0.14);
        });
      }
      const f = Math.min(1, (0.32 - t) / 0.12);
      for (let i = 0; i < main.length - 1; i++) {
        this.line(this.hot, main[i], main[i + 1], 0.1, 0.09, light(1, 1, 1, f), light(1, 1, 1, f));
        this.line(this.glow, main[i], main[i + 1], 0.6, 0.6, light(0.55, 1, 0.7, 0.55 * f), light(0.55, 1, 0.7, 0.55 * f), 'sides');
      }
      for (const twig of twigs) for (let i = 0; i < 3; i++) this.line(this.hot, twig[i], twig[i + 1], 0.03, 0.02, light(0.9, 1, 0.94, 0.7 * f), light(0.9, 1, 0.94, 0.5 * f));
      this.billboard(this.glow, x, 0.5, z, 2, light(0.5, 1, 0.65, 0.6 * f));
      this.flat(this.glow, x, 0.1, z, 2.6, light(0.45, 1, 0.6, 0.45 * f));
    });
  }

  /** A spark that jumps between two targets. */
  arc(a: Vec, b: Vec) {
    this.lamp(b[0], 1.2, b[2], [0.6, 1, 1], 2.4, 4, 0.2);
    this.run(0.18, (t) => {
      const f = 1 - t / 0.18;
      let from = a;
      for (let i = 1; i <= 6; i++) {
        const k = i === 6 ? 0 : 0.18;
        const to: Vec = [lerp(a[0], b[0], i / 6) + R(-k, k), lerp(a[1], b[1], i / 6) + R(-k, k), lerp(a[2], b[2], i / 6) + R(-k, k)];
        this.line(this.hot, from, to, 0.05, 0.05, light(0.8, 1, 1, f), light(0.8, 1, 1, f));
        this.line(this.glow, from, to, 0.3, 0.3, light(0.3, 0.9, 1, 0.5 * f), light(0.3, 0.9, 1, 0.5 * f), 'sides');
        from = to;
      }
    });
  }

  /** The frost beam: `ends` gives the hand and the far end while the caster turns. */
  frost(ends: () => [Vec, Vec] | null, lasts: number) {
    let lampIn = 0;
    this.run(lasts, (t, dt) => {
      const now = ends();
      if (!now) return;
      const [a, b] = now;
      const f = Math.min(1, t / 0.12, (lasts - t) / 0.25);
      const l = Math.hypot(b[0] - a[0], b[2] - a[2]) || 1;
      const [ux, uz] = [(b[0] - a[0]) / l, (b[2] - a[2]) / l];
      const parts = Math.ceil(l / 0.22);
      for (let i = 0; i < parts; i++) {
        const [q, r] = [i / parts, (i + 1) / parts];
        const w = 0.14 + q * 0.62;
        const at = (s: number, side: number): Vec => [
          lerp(a[0], b[0], s) - uz * side * w, lerp(a[1] * 0.55, 0.14, Math.min(1, s * 3)), lerp(a[2], b[2], s) + ux * side * w,
        ];
        for (let k = 0; k < 4; k++) {
          const s = -1 + k * 0.5;
          const strength = (k === 1 || k === 2 ? 0.62 : 0.3) * (0.7 + 0.5 * hash(i, k, Math.floor(t * 14))) * f * (1 - q * 0.35);
          this.glow.quad(at(q, s), at(q, s + 0.5), at(r, s + 0.5), at(r, s), light(lerp(0.35, 0.02, q), lerp(1, 0.18, q), lerp(0.95, 0.85, q), strength));
        }
        if (R() < 0.16 * f) {
          const s = R(-1, 1);
          const p = at(q, s);
          this.cube(q < 0.45 ? 'cyan' : 'blue', p[0], 0.2, p[2], ux * 2, R(0.4, 1.6), uz * 2, R(0.05, 0.11), R(0.2, 0.5));
        }
      }
      this.billboard(this.glow, a[0], a[1], a[2], 0.8, light(0.4, 1, 1, 0.8 * f));
      lampIn -= dt;
      if (lampIn < 0) {
        lampIn = 0.09;
        this.lamp(lerp(a[0], b[0], 0.35), 1, lerp(a[2], b[2], 0.35), [0.2, 0.75, 1], 2.4, 5, 0.14);
      }
    });
  }

  poisonRing(x: number, z: number, r: number) {
    this.shake(0.22, x, z);
    this.dust(x, z, 30);
    this.lamp(x, 1.5, z, [0.2, 1, 0.3], 1.3, r + 2, 1.3);
    this.run(1.4, (t) => {
      const q = t / 1.4;
      const now = Math.min(r, r * (t / 1));
      const width = Math.min(now, 2.3) * (1 - q * 0.35);
      const f = q < 0.7 ? 1 : 1 - (q - 0.7) / 0.3;
      this.circle(this.glow, x, z, now, width * 0.4, light(0.12, 1, 0.2, 0.95 * f), light(0.05, 0.62, 0.12, 0.5 * f), 0.1, 72);
      this.circle(this.glow, x, z, now - width * 0.4, width * 0.6, light(0.05, 0.62, 0.12, 0.5 * f), NOTHING, 0.1, 72);
      for (let i = 0; i < 8; i++) {
        const a = R(6.28);
        if (R() < 0.5 * f) this.cube('green', x + Math.cos(a) * now, 0.2, z + Math.sin(a) * now, Math.cos(a) * 1.5, R(0.4, 1.4), Math.sin(a) * 1.5, R(0.05, 0.1), R(0.3, 0.7));
      }
    });
  }

  /** Poison or smoke that hangs over a spot. */
  cloud(what: 'poison' | 'smoke', x: number, z: number, r: number, lasts: number) {
    const smoky = what === 'smoke';
    const puffs = Array.from({ length: smoky ? 46 : 18 }, () => ({
      a: R(6.28), r: Math.sqrt(R()) * r * 0.85, y: R(0.25, smoky ? 1.9 : 1.1), size: R(0.7, 1.3) * (smoky ? 1.25 : r / 2.2), spin: R(-0.6, 0.6),
    }));
    let lampIn = 0;
    this.run(lasts, (t, dt) => {
      const f = Math.min(1, t / 0.4, (lasts - t) / 0.7);
      for (const p of puffs) {
        p.a += p.spin * dt;
        const [px, pz] = [x + Math.cos(p.a) * p.r, z + Math.sin(p.a) * p.r];
        const y = p.y + Math.sin(t * 1.7 + p.a) * 0.12;
        this.billboard(this.mist, px, y, pz, p.size, smoky ? veil(0.56, 0.56, 0.6, 0.72 * f) : veil(0.1, 0.42, 0.08, 0.3 * f));
        if (!smoky) this.billboard(this.glow, px, y, pz, p.size * 0.8, light(0.12, 0.85, 0.1, 0.2 * f));
      }
      if (smoky) return;
      this.flat(this.glow, x, 0.1, z, r * 1.2, light(0.1, 0.9, 0.12, 0.5 * f));
      if (R() < dt * 26) this.cube('green', x + R(-r, r) * 0.6, R(0.1, 0.6), z + R(-r, r) * 0.6, 0, R(0.5, 1.3), 0, R(0.05, 0.12), R(0.6, 1.3));
      lampIn -= dt;
      if (lampIn < 0) {
        lampIn = 0.18;
        this.lamp(x, 1.1, z, [0.2, 1, 0.2], 2.6 * f, 5.5, 0.26);
      }
    });
  }

  /** A blow into the ground. */
  slam(x: number, z: number, r: number, strong = false) {
    this.shake(strong ? 0.6 : 0.4, x, z);
    this.burst('dirt', 60, x, 0.15, z, r * 1.6, 3.4, [0.07, 0.2], [0.5, 1.2], 0.6);
    this.burst('stone', 24, x, 0.2, z, r * 1.5, 3.8, [0.08, 0.2], [0.7, 1.4], 0.6);
    this.dust(x, z, 30);
    if (strong) this.lamp(x, 1.6, z, [1, 0.85, 0.5], 5, r * 2.4, 0.5);
    this.run(0.45, (t) => {
      const q = t / 0.45;
      const f = 1 - q;
      this.circle(this.glow, x, z, r * (0.25 + 0.75 * smooth(q)), 0.7 * f + 0.1, light(1, 0.85, 0.5, 0.8 * f), NOTHING);
      if (strong) this.flat(this.glow, x, 0.12, z, r * 1.3, light(1, 0.8, 0.4, 0.5 * f * f));
    });
    this.stain(this.burns, x, z, strong ? 60 : 24, r * 0.45, [0.1, 0.22]);
  }

  /** Marks the ground before a blow lands there. */
  warn(x: number, z: number, r: number, lasts: number) {
    this.run(lasts, (t) => {
      const q = t / lasts;
      const pulse = 0.55 + 0.25 * Math.sin(t * 14);
      this.circle(this.glow, x, z, r, 0.16, light(1, 0.22, 0.12, pulse), light(1, 0.22, 0.12, pulse * 0.6));
      this.circle(this.glow, x, z, r * q, r * q, light(1, 0.2, 0.1, 0.22), light(1, 0.2, 0.1, 0.06));
    });
  }

  hook(from: () => Vec, to: Vec) {
    this.run(0.35, (t) => {
      const a = from();
      const q = t < 0.1 ? t / 0.1 : 1 - (t - 0.1) / 0.25;
      const end: Vec = [lerp(a[0], to[0], q), lerp(a[1], to[1], q), lerp(a[2], to[2], q)];
      this.line(this.mist, a, end, 0.05, 0.05, veil(0.75, 0.72, 0.66, 1), veil(0.75, 0.72, 0.66, 1));
      this.billboard(this.glow, ...end, 0.4, light(1, 0.9, 0.6, 0.5));
    });
  }

  blink(x: number, z: number) {
    this.burst('gold', 24, x, 0.9, z, 2.4, 0.6, [0.05, 0.11], [0.25, 0.6], 0.4);
    this.run(0.3, (t) => this.billboard(this.glow, x, 1, z, 1.5 - t * 2, light(1, 0.85, 0.45, 0.7 * (1 - t / 0.3))));
  }

  levelUp(at: () => Vec) {
    this.run(0.9, (t) => {
      const [x, , z] = at();
      const f = 1 - t / 0.9;
      this.circle(this.glow, x, z, 0.5 + t * 1.4, 0.3, light(1, 0.85, 0.35, f), NOTHING);
      if (R() < 0.7) this.cube('gold', x + R(-0.6, 0.6), 0.2, z + R(-0.6, 0.6), 0, R(1.5, 3), 0, R(0.05, 0.1), R(0.5, 0.9));
    });
  }

  tick(dt: number) {
    for (const j of this.jobs) {
      j.t += dt;
      if (j.t < j.lasts) j.each(j.t, dt);
      else j.end?.();
    }
    this.jobs = this.jobs.filter((j) => j.t < j.lasts);
    for (const t of this.trails) this.drawTrail(t, dt);
    this.trails = this.trails.filter((t) => t.on || t.points.length);
    for (const l of this.lamps) {
      if (!l.e.enabled) continue;
      l.left -= dt;
      if (l.left <= 0) l.e.enabled = false;
      else l.e.light!.intensity = l.strength * Math.min(1, (l.left / l.lasts) * 1.4);
    }
    for (const c of Object.values(this.cubes)) c.tick(dt);
    this.bloodDrops.tick(dt);
    this.blood.tick();
    this.burns.tick();
    for (const s of [this.hot, this.glow, this.mist]) s.flush();
  }

  private drawTrail(t: Trail, dt: number) {
    for (const p of t.points) p.t += dt;
    if (t.on) t.points.push({ t: 0, at: t.at() });
    t.points = t.points.filter((p) => p.t < t.life);
    const c = (strength: number) => light(...t.color, strength);
    for (let i = 0; i < t.points.length - 1; i++) {
      const [a, b] = [t.points[i], t.points[i + 1]];
      const [fa, fb] = [1 - a.t / t.life, 1 - b.t / t.life];
      if (Array.isArray(a.at[0])) {
        this.sweep(a.at as [Vec, Vec], b.at as [Vec, Vec], t.around?.() ?? [0, 0, 0], fa, fb, c);
        continue;
      }
      const [p, q] = [a.at as Vec, b.at as Vec];
      this.line(t.hot ? this.hot : this.glow, p, q, t.width * fa, t.width * fb, c(fa * fa * 0.8), c(fb * fb * 0.8));
      this.line(this.glow, p, q, t.width * 5 * fa, t.width * 5 * fb, c(0.55 * fa), c(0.55 * fb), 'sides');
    }
  }

  /** The bright arc behind a blade, bent around the one who swings it. */
  private sweep(a: [Vec, Vec], b: [Vec, Vec], o: Vec, fa: number, fb: number, c: (strength: number) => Tint) {
    const polar = (p: Vec) => [Math.atan2(p[0] - o[0], p[2] - o[2]), Math.hypot(p[0] - o[0], p[2] - o[2]), p[1]];
    const between = (p: number[], q: number[], t: number): Vec => {
      const g = p[0] + Math.atan2(Math.sin(q[0] - p[0]), Math.cos(q[0] - p[0])) * t;
      const r = lerp(p[1], q[1], t);
      return [o[0] + Math.sin(g) * r, lerp(p[2], q[2], t), o[2] + Math.cos(g) * r];
    };
    const middle = (p: Vec, q: Vec) => p.map((v, i) => lerp(v, q[i], 0.8)) as Vec;
    const [a0, a1, b0, b1] = [polar(a[0]), polar(a[1]), polar(b[0]), polar(b[1])];
    for (let k = 0; k < 5; k++) {
      const [s, e] = [k / 5, (k + 1) / 5];
      const [f0, f1] = [lerp(fa, fb, s), lerp(fa, fb, e)];
      const [i0, i1, o0, o1] = [between(a0, b0, s), between(a0, b0, e), between(a1, b1, s), between(a1, b1, e)];
      this.glow.quad(i0, i1, o1, o0, NOTHING, NOTHING, c(0.6 * f1 * f1), c(0.6 * f0 * f0));
      this.hot.quad(middle(i0, o0), middle(i1, o1), o1, o0, NOTHING, NOTHING, c(0.3 * f1 * f1), c(0.3 * f0 * f0));
    }
  }
}
