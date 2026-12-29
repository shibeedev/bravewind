import { type GameMap, type Point, collide } from './map.ts';

export const BODY = 0.42;
const PUSH_FADE = 9;

/** A moving body. `vx`, `vz` is a push that fades out: a dash, a knockback, a hook. */
export interface Body extends Point {
  vx: number;
  vz: number;
}

/** One step of movement, the same in the browser and on the server. */
export function move(map: GameMap, b: Body, mx: number, mz: number, speed: number, dt: number, r = BODY) {
  const l = Math.hypot(mx, mz) || 1;
  const dx = ((mx / l) * speed + b.vx) * dt;
  const dz = ((mz / l) * speed + b.vz) * dt;
  // In short pieces: a dash covers a metre at once and would end up behind a wall.
  const parts = Math.max(1, Math.ceil(Math.hypot(dx, dz) / 0.2));
  for (let i = 0; i < parts; i++) {
    b.x += dx / parts;
    b.z += dz / parts;
    collide(map, b, r);
  }
  const fade = Math.exp(-dt * PUSH_FADE);
  b.vx = Math.abs(b.vx) < 0.05 ? 0 : b.vx * fade;
  b.vz = Math.abs(b.vz) < 0.05 ? 0 : b.vz * fade;
}

/** The push that carries a body `metres` far before it fades out, for steps of `dt`. */
export const pushFor = (metres: number, dt: number) => (metres * (1 - Math.exp(-dt * PUSH_FADE))) / dt;
