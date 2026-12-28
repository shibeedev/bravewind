import { MAP, STEP, angleBetween, distance, lerp, move, type Body, type Point, type SelfView } from '@arena/shared';

/** Farther than this between two snapshots is a jump, not a walk. */
const JUMP = 2.6;

export interface Pose extends Point {
  /** Facing, radians. */
  a: number;
  speed: number;
}

/** Where somebody else was, played back a moment late so it can be smooth. */
export class Track {
  private points: (Pose & { t: number })[] = [];

  push(t: number, pose: Pose) {
    this.points.push({ t, ...pose });
    if (this.points.length > 12) this.points.shift();
  }

  at(t: number): Pose {
    const p = this.points;
    let i = p.length - 1;
    while (i > 0 && p[i].t > t) i--;
    const [from, to] = [p[i], p[i + 1]];
    if (!to || t <= from.t || distance(from.x, from.z, to.x, to.z) > JUMP) return from;
    const k = (t - from.t) / (to.t - from.t);
    return { x: lerp(from.x, to.x, k), z: lerp(from.z, to.z, k), a: from.a + angleBetween(to.a, from.a) * k, speed: to.speed };
  }
}

/**
 * The own character moves at once, without waiting for the server: every step is run here too and
 * run again on top of the server's answer when that arrives.
 */
export class Prediction {
  speed = 0;
  private body: Body = { x: 0, z: 0, vx: 0, vz: 0 };
  private before: Point = { x: 0, z: 0 };
  private pending: { q: number; mx: number; mz: number }[] = [];
  private q = 0;
  private lag = 0;
  /** Distance between what was shown and what is right, melting away. */
  private slip: Point = { x: 0, z: 0 };
  private known = false;

  /** Calls `send` for every step that is due. */
  advance(dt: number, mx: number, mz: number, send: (q: number) => void) {
    this.lag = Math.min(this.lag + dt, 0.2);
    while (this.lag >= STEP) {
      this.lag -= STEP;
      this.before = { x: this.body.x, z: this.body.z };
      const step = { q: ++this.q, mx, mz };
      this.pending.push(step);
      if (this.pending.length > 90) this.pending.shift();
      move(MAP, this.body, mx, mz, this.speed, STEP);
      send(step.q);
    }
    const melt = Math.exp(-dt * 11);
    this.slip.x *= melt;
    this.slip.z *= melt;
  }

  /** Takes the server's word and runs the steps it has not seen yet. */
  correct(me: SelfView, ack: number) {
    const shown = this.at();
    this.speed = me.speed;
    this.pending = this.pending.filter((s) => s.q > ack);
    this.body = { x: me.x, z: me.z, vx: me.vx, vz: me.vz };
    this.before = { x: me.x, z: me.z };
    for (const s of this.pending) {
      this.before = { x: this.body.x, z: this.body.z };
      move(MAP, this.body, s.mx, s.mz, this.speed, STEP);
    }
    this.slip = { x: 0, z: 0 };
    const now = this.at();
    const gap = distance(shown.x, shown.z, now.x, now.z);
    if (this.known && gap < JUMP) this.slip = { x: shown.x - now.x, z: shown.z - now.z };
    this.known = true;
  }

  /** The server forgets the count when a connection is replaced. */
  restart() {
    this.pending = [];
    this.q = 0;
  }

  at(): Point {
    const k = this.lag / STEP;
    return { x: lerp(this.before.x, this.body.x, k) + this.slip.x, z: lerp(this.before.z, this.body.z, k) + this.slip.z };
  }
}

/** Match time of the server, estimated from when its snapshots arrive. */
export class ServerClock {
  private ahead = -Infinity;
  hear(t: number, now: number) {
    // Late snapshots say little: trust the quickest one, and forget it slowly. Unless the server fell behind.
    const lead = t - now;
    this.ahead = this.ahead - lead > 0.4 ? lead : Math.max(this.ahead - 0.0015, lead);
  }
  at(now: number) {
    return now + this.ahead;
  }
}
