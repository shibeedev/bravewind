import * as pc from 'playcanvas';
import { clamp } from '@arena/shared';
import type { Joint } from './rig.ts';

/** Joints the movements know nothing about. They follow from the pose of their neighbours. */
const EXTRA = /^(spine|upperChest|clavicle_[LR]|\w+Twist_[LR])$/;
export const isExtra = (name: string) => EXTRA.test(name);

const SPINE = 0.3;
const CHEST = 0.65;
/** The shoulder rises with an arm that is lifted more than this many degrees, and goes forward with it. */
const SHOULDER = { free: 20, share: 0.3, most: 32, forward: 14 };
/** Middle of how far the movements roll an upper arm, in degrees. */
const ROLL = 75;
const DEG = Math.PI / 180;

const between = (from: pc.Quat, to: pc.Quat) => from.clone().invert().mul(to);

/** Finds the turns of the extra joints, all in the space of the body and against the resting pose. */
export class FullRig {
  private readonly joints: Joint[];
  private readonly at: Record<string, number>;

  constructor(joints: Joint[]) {
    this.joints = joints;
    this.at = Object.fromEntries(joints.map((j, i) => [j.name, i]));
  }

  private way(from: string, to: string) {
    const [a, b] = [from, to].map((n) => this.joints[this.at[n]].position);
    return new pc.Vec3(b[0] - a[0], b[1] - a[1], b[2] - a[2]).normalize();
  }

  /** `turns` holds the known joints already. */
  fill(turns: pc.Quat[]) {
    const { at } = this;
    const pelvis = turns[at.pelvis];
    const full = turns[at.chest].clone();
    turns[at.spine] = new pc.Quat().slerp(pelvis, full, SPINE);
    turns[at.chest] = new pc.Quat().slerp(pelvis, full, CHEST);
    turns[at.upperChest] = full;
    for (const [s, side] of [['L', 1], ['R', -1]] as const) {
      const arm = turns[at[`upperarm_${s}`]];
      const rest = this.way(`upperarm_${s}`, `forearm_${s}`);
      const now = between(full, arm).transformVector(rest, new pc.Vec3());
      const up = Math.asin(clamp(now.y, -1, 1)) - Math.asin(clamp(rest.y, -1, 1));
      const lift = Math.min(SHOULDER.most, SHOULDER.share * Math.max(0, up / DEG - SHOULDER.free));
      const swing = SHOULDER.forward * clamp(now.z, -1, 1) * Math.max(0, 1 - Math.abs(now.y));
      const shoulder = full.clone()
        .mul(new pc.Quat().setFromAxisAngle(pc.Vec3.UP, -side * swing))
        .mul(new pc.Quat().setFromAxisAngle(new pc.Vec3(0, 0, 1), side * lift));
      turns[at[`clavicle_${s}`]] = shoulder;
      turns[at[`upperarmTwist_${s}`]] = this.half(shoulder, arm, rest, side * ROLL * DEG);
      turns[at[`thighTwist_${s}`]] = this.half(pelvis, turns[at[`thigh_${s}`]], this.way(`thigh_${s}`, `shin_${s}`), 0);
      const fore = turns[at[`forearm_${s}`]];
      const along = this.way(`forearm_${s}`, `hand_${s}`);
      const roll = between(fore, turns[at[`hand_${s}`]]);
      const k = roll.x * along.x + roll.y * along.y + roll.z * along.z;
      const n = Math.hypot(k, roll.w);
      const twist = n > 1e-6 ? new pc.Quat((along.x * k) / n, (along.y * k) / n, (along.z * k) / n, roll.w / n) : new pc.Quat();
      turns[at[`forearmTwist_${s}`]] = fore.clone().mul(twist);
    }
  }

  /** Points like the limb, with half of its roll. Without a middle there is no roll at all. */
  private half(base: pc.Quat, limb: pc.Quat, rest: pc.Vec3, middle: number) {
    const now = between(base, limb).transformVector(rest, new pc.Vec3());
    const turn = base.clone().mul(new pc.Quat().setFromDirections(rest, now));
    if (!middle) return turn;
    const roll = between(turn, limb);
    const off = 2 * Math.atan2(roll.x * rest.x + roll.y * rest.y + roll.z * rest.z, roll.w) - middle;
    const all = middle + off - 2 * Math.PI * Math.round(off / (2 * Math.PI));
    return turn.mul(new pc.Quat().setFromAxisAngle(rest, all / 2 / DEG));
  }
}
