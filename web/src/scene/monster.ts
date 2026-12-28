import * as pc from 'playcanvas';
import { clamp, type MonsterId } from '@arena/shared';
import { matte, squared } from './materials.ts';
import type { MonsterModel, MonsterModelId, Models } from './models.ts';
import { Rig, turnTo, type Step } from './rig.ts';

const MODEL: Record<MonsterId, MonsterModelId> = { zombie: 'zom', elite: 'elite', bloater: 'fat', hound: 'dog', boss: 'fat' };
/** The boss is the bloater at twice its size. */
const SCALE: Record<MonsterId, number> = { zombie: 1, elite: 1.05, bloater: 1, hound: 1, boss: 2 };
const SMALL = 0.62;
/** Heights for wounds and words above the head. */
export const TOP: Record<MonsterId, number> = { zombie: 2.1, elite: 2.4, bloater: 2.6, hound: 1.75, boss: 5 };

export type MonsterAct = 'wind' | 'hit' | 'slam' | 'swell' | 'call';
const ACTS: Record<MonsterModelId, Partial<Record<MonsterAct, Step>>> = {
  zom: { wind: { clip: 'attack', from: 0.1, to: 0.62 }, hit: { clip: 'attack', from: 0.62, to: 1.5, rate: 1.5 } },
  elite: { wind: { clip: 'attack', from: 0.15, to: 0.72, rate: 1.2 }, hit: { clip: 'attack', from: 0.72, to: 1.6, rate: 1.5 } },
  fat: {
    swell: { clip: 'attack', from: 0.5, to: 1.3, rate: 0.7 },
    wind: { clip: 'attack', from: 0.2, to: 0.9, rate: 0.75 },
    slam: { clip: 'attack', from: 0.9, to: 1.9, rate: 1.4 },
    call: { clip: 'yell', rate: 1.2 },
  },
  dog: { wind: { clip: 'attack', from: 0, to: 0.2, rate: 0.45 }, hit: { clip: 'attack', from: 0.2, to: 0.83, rate: 1.5 } },
};
/** Wind-ups hold their last pose until the blow lands. */
const HOLDS: MonsterAct[] = ['wind', 'swell'];

/** Materials of the monsters, one per model and one more for the boss. */
export class MonsterPaint {
  private readonly made = new Map<string, pc.StandardMaterial>();
  private readonly device: pc.GraphicsDevice;
  constructor(device: pc.GraphicsDevice) {
    this.device = device;
  }

  of(model: MonsterModel, kind: MonsterId, ally: boolean) {
    const key = `${model.id}${kind === 'boss'}${ally}`;
    let m = this.made.get(key);
    if (!m) {
      m = matte();
      m.diffuseVertexColor = false;
      m.diffuseMap = model.texture;
      m.cull = pc.CULLFACE_NONE;
      m.twoSidedLighting = true;
      if (model.glow) {
        m.emissive = ally ? new pc.Color(0.5, 1, 0.4) : new pc.Color(1, 1, 1);
        m.emissiveMap = model.glow;
        m.emissiveIntensity = model.id === 'dog' ? 1.1 : 0.55;
      }
      if (kind === 'boss') m.diffuse = new pc.Color(1, 0.78, 0.72);
      m = squared(this.device, m, { dark: 0.84, bright: 1.18, keepSkin: false });
      this.made.set(key, m);
    }
    return m;
  }
}

/** One monster on screen. */
export class MonsterRig extends Rig {
  facing = Math.random() * 360;
  speed = 0;
  dead = false;
  /** 0 to 1 while a bloater swells. */
  puff = 0;
  readonly kind: MonsterId;
  readonly model: MonsterModelId;
  readonly size: number;
  private yaw = this.facing;
  private time = Math.random() * 9;
  private acting = 0;
  private flinching = 0;
  private flash = 0;
  private flashing = false;
  private jiggle = 0;
  private jiggleSpeed = 0;
  private lastHips = 0;
  private readonly part: pc.MeshInstance;
  private readonly material: pc.Material;
  private readonly white: pc.Material;
  private readonly walk: string;

  constructor(models: Models, paint: MonsterPaint, white: pc.Material, kind: MonsterId, options: { small: boolean; ally: boolean }) {
    const model = models.monsters[MODEL[kind]];
    const size = SCALE[kind] * (options.small ? SMALL : 1);
    super(model, size);
    this.kind = kind;
    this.model = model.id;
    this.size = size;
    this.white = white;
    this.material = paint.of(model, kind, options.ally);
    const reach = 2.4 * Math.max(1, size);
    const bounds = new pc.BoundingBox(new pc.Vec3(0, size, 0), new pc.Vec3(reach, reach, reach));
    this.part = this.skinned(model.mesh, this.material, 90, bounds);
    const shell = new pc.Entity();
    this.body.addChild(shell);
    shell.addComponent('render', { meshInstances: [this.part], castShadows: true, receiveShadows: true, customAabb: bounds });
    this.walk = kind === 'zombie' && Math.random() < 0.5 ? 'walk2' : 'walk';
    this.go('idle', 0, 0.8 + Math.random() * 0.4, Math.random());
  }

  act(name: MonsterAct) {
    const step = ACTS[this.model][name];
    const clip = step && this.clipOf(step.clip);
    if (!step || !clip) return;
    const [from, to, rate] = [step.from ?? 0, Math.min(step.to ?? clip.seconds, clip.seconds), step.rate ?? 1];
    this.acting = (to - from) / rate + (HOLDS.includes(name) ? 0.8 : 0);
    this.go(step.clip, name === 'hit' || name === 'slam' ? 0.04 : 0.12, rate, from, to);
  }

  hit() {
    this.flash = 1;
    // Elites, the boss and hounds do not flinch.
    if (this.kind === 'zombie' || this.kind === 'bloater') this.flinching = 0.16;
  }

  tick(dt: number) {
    this.time += dt;
    this.acting -= dt;
    this.flinching -= dt;
    if (this.dead) {
      if (this.clip !== 'die') this.go('die', 0.1, this.model === 'fat' ? 1.9 : 1.5);
    } else if (this.acting <= 0) {
      const run = this.speed > 4 && this.clipOf('run');
      const want = this.flinching > 0 ? 'hit' : this.speed > 0.3 ? (run ? 'run' : this.walk) : 'idle';
      if (this.clip !== want) this.go(want, want === 'hit' ? 0.04 : 0.18);
      const pace = this.clipOf(want)?.pace ?? 1;
      this.rate = want === 'idle' || want === 'hit' ? 1 : clamp(this.speed / (pace * this.size), 0.5, 2.6);
    }
    this.pose(dt);
    this.wobble(dt);
    this.yaw = turnTo(this.yaw, this.facing, 1 - Math.exp(-dt * (this.model === 'dog' ? 9 : 6)));
    this.root.setLocalEulerAngles(0, this.yaw, 0);
    this.flash = Math.max(0, this.flash - dt * 9);
    const on = this.flash > 0.25;
    if (on !== this.flashing) {
      this.flashing = on;
      this.part.material = on ? this.white : this.material;
    }
  }

  /** The belly follows the steps a little late, and grows before it bursts. */
  private wobble(dt: number) {
    const { belly } = this.bones;
    if (!belly) return;
    const y = this.hips[1];
    this.jiggleSpeed += (-this.jiggle * 160 - this.jiggleSpeed * 9 - (y - this.lastHips) * 900) * dt;
    this.lastHips = y;
    this.jiggle = clamp(this.jiggle + this.jiggleSpeed * dt, -0.16, 0.16);
    const s = 1 + this.puff * 0.55 + (this.puff > 0 ? Math.sin(this.time * 38) * 0.03 * this.puff : 0);
    belly.setLocalScale(s * (1 + this.jiggle * 0.3), s * (1 - this.jiggle * 0.4), s * (1 + this.jiggle * 0.35));
  }
}
