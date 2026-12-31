import * as pc from 'playcanvas';
import { clamp, lerp } from '@arena/shared';

/** A movement, sampled once into joint rotations so playing it back costs next to nothing. */
export interface Clip {
  frames: number;
  /** Rotations of all joints, frame after frame. */
  turns: Float32Array;
  /** Shift of the hips for each frame. */
  root: Float32Array;
  seconds: number;
  loop: boolean;
  /** Metres per second the feet move at. */
  pace: number;
}

export interface Joint {
  name: string;
  parent: number;
  position: [number, number, number];
}

export interface Skeleton {
  joints: Joint[];
  clips: Record<string, Clip>;
  skin: pc.Skin;
}

export interface Step {
  clip: string;
  from?: number;
  to?: number;
  rate?: number;
}

const q0 = new pc.Quat();
const q1 = new pc.Quat();
const mixed = new pc.Quat();

/** A part that bends with these joints. Its skin has to be destroyed with it. */
export function bend(mesh: pc.Mesh, material: pc.Material, joints: pc.Entity[]) {
  const part = new pc.MeshInstance(mesh, material);
  part.skinInstance = new pc.SkinInstance(mesh.skin!);
  part.skinInstance.bones = joints;
  return part;
}

/** A posed skeleton that blends from one movement to the next. Heroes and monsters are built on it. */
export class Rig {
  readonly root = new pc.Entity();
  readonly body = new pc.Entity();
  readonly bones: Record<string, pc.Entity>;
  protected readonly joints: pc.Entity[];
  protected clip = '';
  protected clipTime = 0;
  protected rate = 1;
  protected clipEnd = Infinity;
  protected hips: [number, number, number] = [0, 0, 0];
  private readonly skeleton: Skeleton;
  private readonly now: Float32Array;
  private readonly before: Float32Array;
  private hipsBefore: [number, number, number] = [0, 0, 0];
  private blendDone = 1;
  private blendTime = 0.1;
  private readonly skins: pc.SkinInstance[] = [];

  constructor(skeleton: Skeleton, scale: number) {
    this.skeleton = skeleton;
    const { joints } = skeleton;
    this.root.addChild(this.body);
    this.body.setLocalScale(scale, scale, scale);
    this.joints = joints.map((j) => new pc.Entity(j.name));
    joints.forEach((j, i) => {
      const above = j.parent >= 0 ? joints[j.parent].position : [0, 0, 0];
      (j.parent >= 0 ? this.joints[j.parent] : this.body).addChild(this.joints[i]);
      this.joints[i].setLocalPosition(j.position[0] - above[0], j.position[1] - above[1], j.position[2] - above[2]);
    });
    this.bones = Object.fromEntries(joints.map((j, i) => [j.name, this.joints[i]]));
    this.now = new Float32Array(joints.length * 4);
    this.before = new Float32Array(joints.length * 4);
  }

  protected clipOf(name: string): Clip | undefined {
    return this.skeleton.clips[name];
  }

  /** A part of the model that bends with the skeleton. */
  protected skinned(mesh: pc.Mesh, material: pc.Material, bucket: number, bounds: pc.BoundingBox) {
    const part = bend(mesh, material, this.joints);
    this.skins.push(part.skinInstance!);
    part.setCustomAabb(bounds);
    part.drawBucket = bucket;
    return part;
  }

  protected go(name: string, fade = 0.12, rate = 1, from = 0, to = Infinity) {
    if (!this.clipOf(name)) return;
    this.before.set(this.now);
    this.hipsBefore = [...this.hips];
    this.clip = name;
    this.clipTime = from;
    this.clipEnd = to;
    this.rate = rate;
    this.blendDone = fade ? 0 : 1;
    this.blendTime = fade || 1;
  }

  protected pose(dt: number) {
    const clip = this.clipOf(this.clip);
    if (!clip) return;
    this.clipTime += dt * this.rate;
    if (clip.loop) this.clipTime %= clip.seconds;
    else this.clipTime = Math.min(this.clipTime, this.clipEnd, clip.seconds);
    this.blendDone = Math.min(1, this.blendDone + dt / this.blendTime);
    const k = this.blendDone * this.blendDone * (3 - 2 * this.blendDone);
    const at = (this.clipTime / clip.seconds) * (clip.frames - 1);
    const f = Math.min(clip.frames - 2, Math.floor(at));
    const u = at - f;
    const n = this.joints.length;
    const { turns } = clip;
    for (let i = 0; i < n; i++) {
      const a = (f * n + i) * 4;
      const b = a + n * 4;
      q0.set(turns[a], turns[a + 1], turns[a + 2], turns[a + 3]);
      q1.set(turns[b], turns[b + 1], turns[b + 2], turns[b + 3]);
      mixed.slerp(q0, q1, u);
      const o = i * 4;
      if (k < 1) {
        q0.set(this.before[o], this.before[o + 1], this.before[o + 2], this.before[o + 3]);
        q1.copy(mixed);
        mixed.slerp(q0, q1, k);
      }
      this.now[o] = mixed.x;
      this.now[o + 1] = mixed.y;
      this.now[o + 2] = mixed.z;
      this.now[o + 3] = mixed.w;
      this.joints[i].setLocalRotation(mixed);
    }
    for (let i = 0; i < 3; i++) {
      this.hips[i] = lerp(this.hipsBefore[i], lerp(clip.root[f * 3 + i], clip.root[f * 3 + 3 + i], u), k);
    }
    const rest = this.skeleton.joints[0].position;
    this.joints[0].setLocalPosition(rest[0] + this.hips[0], rest[1] + this.hips[1], rest[2] + this.hips[2]);
  }

  destroy() {
    this.root.destroy();
    // The engine forgets these, with their textures, when it destroys the parts.
    for (const skin of this.skins) skin.destroy();
  }
}

/** Turns an angle towards another the short way, both in degrees. */
export const turnTo = (from: number, to: number, k: number) => from + ((((to - from + 540) % 360) + 360) % 360 - 180) * clamp(k);
