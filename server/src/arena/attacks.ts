import { CLASSES, GUNS, GUN_RULES, STEP, angleBetween, distance, gunOf, type GunId } from '@arena/shared';
import type { Arena } from './arena.ts';
import { basicHit } from './damage.ts';
import { shoot } from './shots.ts';
import { attackOf, bulletOf } from './stats.ts';
import type { Player } from './types.ts';

/** Moment of each cut of the sword chain, matching the animation. */
const CUT_AT = [0.14, 0.13, 0.21];
const CUT_ARC = 1.35;
const LOOSE_AT = 0.16;
const SWING_BUSY = 0.26;
const CHAIN_KEEPS = 1.1;
const FIRING = 0.25;

/** Starts a basic attack where the player aims, if the pace of the class allows it. */
export function strike(arena: Arena, p: Player) {
  const { time } = arena;
  if (time < p.attackAt || time < p.lockUntil || time < p.stunUntil) return;
  const gun = gunOf(p.worn);
  if (gun) return fire(arena, p, gun);
  const { pace, range } = CLASSES[p.cls];
  const n = time < p.chainUntil ? p.chain : 0;
  p.attackAt = time + pace - 1e-6;
  p.busyUntil = time + SWING_BUSY;
  p.chain = (n + 1) % 3;
  p.chainUntil = time + CHAIN_KEEPS;
  p.a = Math.atan2(p.aim.x - p.x, p.aim.z - p.z);
  arena.show(p);
  arena.emit({ e: 'swing', id: p.id, n, a: p.a }, p, p);
  arena.after(p.cls === 'warrior' ? CUT_AT[n] : LOOSE_AT, () => {
    if (p.dead || arena.time < p.stunUntil) return;
    if (p.cls === 'warrior') cut(arena, p, range);
    else shoot(arena, p, p.cls === 'archer' ? 'arrow' : 'orb', p.a, range);
  });
}

function fire(arena: Arena, p: Player, gun: GunId) {
  const { time } = arena;
  const { pace, range, spread } = GUNS[gun];
  if (p.loadedAt || p.ammo < 1) return;
  // Steps do not divide the pace evenly: what one bullet waits too long, the next one waits less.
  p.attackAt = Math.max(p.attackAt, time - STEP) + pace - 1e-6;
  if (time - p.shotAt > GUN_RULES.calm) p.burst = 0;
  const off = spread * Math.min(1, p.burst / GUN_RULES.widestAfter) * (arena.random() * 2 - 1);
  p.burst++;
  p.ammo--;
  p.shotAt = time;
  p.firingUntil = time + FIRING;
  p.a = Math.atan2(p.aim.x - p.x, p.aim.z - p.z);
  arena.show(p);
  arena.emit({ e: 'swing', id: p.id, n: 0, a: p.a }, p, p);
  shoot(arena, p, 'bullet', p.a + off, range, bulletOf(p, gun, time));
}

/** Starts loading when the magazine is empty or the gun has been quiet for a while, and finishes it. */
export function tickGun(arena: Arena, p: Player) {
  const gun = gunOf(p.worn);
  if (!gun) return;
  const { magazine, reload } = GUNS[gun];
  if (p.loadedAt) {
    if (arena.time + 1e-6 < p.loadedAt) return;
    p.loadedAt = 0;
    p.ammo = magazine;
  } else if (p.ammo < 1 || (p.ammo < magazine && arena.time - p.shotAt >= GUN_RULES.idleReload)) p.loadedAt = arena.time + reload;
}

function cut(arena: Arena, p: Player, range: number) {
  for (const u of arena.enemiesWithin(p, p.x, p.z, range)) {
    const a = Math.atan2(u.x - p.x, u.z - p.z);
    if (distance(u.x, u.z, p.x, p.z) > u.r && Math.abs(angleBetween(a, p.a)) > CUT_ARC) continue;
    basicHit(arena, p, u, attackOf(p, arena.time), { from: p, a, push: 0.35 });
  }
}
