import {
  CLASSES, GUNS, GUN_RULES, HEAVY, STEP, angleBetween, distance, gunOf, heavyOf, shelteredAim, type ClassId, type GunId, type HeavyId,
} from '@arena/shared';
import type { Arena } from './arena.ts';
import { basicHit } from './damage.ts';
import { shoot } from './shots.ts';
import { blowOf, bulletOf, hasteOf } from './stats.ts';
import type { Player, Unit } from './types.ts';

/** Moment each blow of a chain lands, matching the animation. */
const LANDS: Record<ClassId, number[]> = { warrior: [0.14, 0.13, 0.21], archer: [0.16], mage: [0.16], assassin: [0.1, 0.1, 0.12] };
const CUT_ARC = 1.35;
const STAB_ARC = 1.05;
const SWING_BUSY = 0.26;
const CHAIN_KEEPS = 1.1;
const FIRING = 0.25;

/** Until the next attack. Steps do not divide a pace evenly: what one attack waits too long, the next one waits less. */
const pause = (p: Player, time: number, pace: number) => void (p.attackAt = Math.max(p.attackAt, time - STEP) + pace - 1e-6);

/** Starts a basic attack where the player aims, if the pace of the class allows it. */
export function strike(arena: Arena, p: Player) {
  const { time } = arena;
  if (time < p.attackAt || time < p.lockUntil || time < p.stunUntil) return;
  const gun = gunOf(p.worn);
  if (gun) return fire(arena, p, gun);
  const heavy = heavyOf(p.worn);
  const haste = hasteOf(p, time);
  if (heavy) return swing(arena, p, heavy, haste);
  const { stats, range } = CLASSES[p.cls];
  const n = time < p.chainUntil ? p.chain : 0;
  pause(p, time, 1 / (stats.speed * haste));
  p.busyUntil = time + SWING_BUSY / haste;
  p.chain = (n + 1) % 3;
  p.chainUntil = time + CHAIN_KEEPS;
  p.a = Math.atan2(p.aim.x - p.x, p.aim.z - p.z);
  arena.reveal(p);
  arena.emit({ e: 'swing', id: p.id, n, a: p.a }, p, p);
  const lands = LANDS[p.cls];
  arena.after(lands[n % lands.length] / haste, () => {
    if (p.dead || arena.time < p.stunUntil) return;
    if (p.cls === 'warrior') cut(arena, p, range);
    else if (p.cls === 'assassin') stab(arena, p, range);
    else shoot(arena, p, p.cls === 'archer' ? 'arrow' : 'orb', p.a, range);
  });
}

/** A blow with a weapon for two hands: it takes a while to land, and the arms keep swinging where they aimed. */
function swing(arena: Arena, p: Player, weapon: HeavyId, haste: number) {
  const { pace, lands, ahead, range, arc, push } = HEAVY[weapon];
  const { time } = arena;
  const n = time < p.chainUntil ? p.chain : 0;
  pause(p, time, pace / haste);
  p.busyUntil = time + (lands + 0.12) / haste;
  p.chain = (n + 1) % 2;
  p.chainUntil = time + pace + CHAIN_KEEPS;
  p.a = Math.atan2(p.aim.x - p.x, p.aim.z - p.z);
  arena.reveal(p);
  arena.emit({ e: 'swing', id: p.id, n, a: p.a }, p, p);
  arena.after(lands / haste, () => {
    if (p.dead || arena.time < p.stunUntil) return;
    const at = ahead ? shelteredAim(arena.map, p, { x: p.x + Math.sin(p.a) * ahead, z: p.z + Math.cos(p.a) * ahead }) : { x: p.x, z: p.z };
    if (ahead) arena.emit({ e: 'blast', what: 'hammer', x: at.x, z: at.z, r: range }, at, p);
    for (const u of inFront(arena, p, at, range, arc)) {
      const { damage, type } = blowOf(p, arena.time);
      basicHit(arena, p, u, damage, { type, from: p, a: Math.atan2(u.x - p.x, u.z - p.z), push });
    }
  });
}

function fire(arena: Arena, p: Player, gun: GunId) {
  const { time } = arena;
  const { pace, range, spread } = GUNS[gun];
  if (p.loadedAt || p.ammo < 1) return;
  pause(p, time, pace / hasteOf(p, time));
  if (time - p.shotAt > GUN_RULES.calm) p.burst = 0;
  const off = spread * Math.min(1, p.burst / GUN_RULES.widestAfter) * (arena.random() * 2 - 1);
  p.burst++;
  p.ammo--;
  p.shotAt = time;
  p.firingUntil = time + FIRING;
  p.a = Math.atan2(p.aim.x - p.x, p.aim.z - p.z);
  arena.reveal(p);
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
  for (const u of inFront(arena, p, p, range, CUT_ARC)) {
    const { damage, type } = blowOf(p, arena.time);
    basicHit(arena, p, u, damage, { type, from: p, a: Math.atan2(u.x - p.x, u.z - p.z), push: 0.35 });
  }
}

/** Two quick daggers reach only one target: the nearest in front. */
function stab(arena: Arena, p: Player, range: number) {
  const reach = (u: Unit) => distance(u.x, u.z, p.x, p.z) - u.r;
  const [nearest] = inFront(arena, p, p, range, STAB_ARC).sort((a, b) => reach(a) - reach(b));
  if (!nearest) return;
  const { damage, type } = blowOf(p, arena.time);
  basicHit(arena, p, nearest, damage, { type, from: p, a: Math.atan2(nearest.x - p.x, nearest.z - p.z), push: 0.12 });
}

/** Everything in a circle that lies within `arc` of where the player looks. */
function inFront(arena: Arena, p: Player, at: { x: number; z: number }, range: number, arc: number) {
  return arena.enemiesWithin(p, at.x, at.z, range).filter((u) =>
    distance(u.x, u.z, p.x, p.z) <= u.r || Math.abs(angleBetween(Math.atan2(u.x - p.x, u.z - p.z), p.a)) <= arc);
}
