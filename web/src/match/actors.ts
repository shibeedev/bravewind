import { FLAG, distance, lerp, type MonsterView, type PlayerView, type Point, type Wound } from '@arena/shared';
import type { Effects } from '../scene/effects.ts';
import { Hero } from '../scene/hero.ts';
import { MonsterRig, TOP } from '../scene/monster.ts';
import { drawAuras, drawStorm } from './auras.ts';
import { Track, type Pose } from './motion.ts';

const CORPSE_SECONDS = 1.7;
const DEGREES = 180 / Math.PI;
const SWELL_SECONDS = 1.2;

/** Anybody on screen, the own character included. */
export class Actor implements Point {
  x = 0;
  z = 0;
  a = 0;
  flags = 0;
  wound: Wound = 0;
  /** Of another player. */
  name = '';
  readonly track = new Track();
  readonly rig: Hero | MonsterRig;
  /** Height of the head. */
  readonly top: number;
  /** Match time of the first snapshot this one was missing from. */
  goneAt = Infinity;
  private deadFor = 0;
  private swelling = false;
  private leap: { from: Point; to: Point; t: number; lasts: number } | null = null;

  constructor(rig: Hero | MonsterRig) {
    this.rig = rig;
    this.top = rig instanceof MonsterRig ? TOP[rig.kind] * (rig.size < 1 ? rig.size : 1) : 1.95;
  }

  get hero() {
    return this.rig instanceof Hero ? this.rig : null;
  }
  get dead() {
    return this.rig.dead;
  }
  /** Nothing left to show. */
  get over() {
    return this.deadFor > CORPSE_SECONDS;
  }

  heard(t: number, view: PlayerView | MonsterView, speed: number) {
    this.track.push(t, { x: view.x, z: view.z, a: view.a, speed });
    this.goneAt = Infinity;
    if ('pose' in view) this.swelling = view.pose === 'swell';
  }

  /** Flies there instead of appearing there. */
  jump(to: Point, lasts: number) {
    this.leap = { from: { x: this.x, z: this.z }, to, t: 0, lasts };
  }

  die() {
    this.rig.dead = true;
    this.flags = 0;
  }

  tick(dt: number, pose: Pose, fx: Effects, time: number) {
    const { rig } = this;
    if (rig.dead) this.deadFor += dt;
    else {
      [this.x, this.z, this.a] = [pose.x, pose.z, pose.a];
      rig.facing = pose.a * DEGREES;
      rig.speed = pose.speed;
      if (this.leap) this.fly(this.leap, dt);
    }
    if (rig instanceof Hero) rig.loading = (this.flags & FLAG.reloading) !== 0;
    if (rig instanceof MonsterRig) rig.puff = this.swelling && !rig.dead ? Math.min(1, rig.puff + dt / SWELL_SECONDS) : 0;
    const sink = Math.max(0, this.deadFor - CORPSE_SECONDS + 0.4) * 1.2;
    rig.root.setPosition(this.x, -sink, this.z);
    rig.tick(dt);
    if (this.hero?.gear.sparks && !rig.dead) drawStorm(fx, this.hero);
    drawAuras(fx, time, dt, this.flags, this.x, this.z, this.top);
  }

  private fly(leap: NonNullable<Actor['leap']>, dt: number) {
    leap.t += dt;
    const k = leap.t / leap.lasts;
    // Holds the landing spot until the server says the same.
    if (k > 1.6 || (k >= 1 && distance(this.x, this.z, leap.to.x, leap.to.z) < 0.8)) {
      this.leap = null;
      return;
    }
    this.x = lerp(leap.from.x, leap.to.x, Math.min(1, k));
    this.z = lerp(leap.from.z, leap.to.z, Math.min(1, k));
  }

  destroy() {
    this.rig.destroy();
  }
}
