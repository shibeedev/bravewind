import { STEP, type CloudKind } from '@arena/shared';
import type { Arena } from './arena.ts';
import { hurt, slow } from './damage.ts';
import type { Source } from './types.ts';

/** Lets the last hit land when it falls exactly on the end. */
const LAST_TICK = STEP + 0.001;
/** Seconds between two hits. */
const CLOUD_STEP = 0.5;

/** Poison in the air or fire on the ground: magic damage every second to whoever stands in it. */
export function spread(arena: Arena, what: 'poison' | 'fire', by: Source, at: { x: number; z: number }, r: number, lasts: number, damage: number) {
  arena.clouds.push({ what, by, x: at.x, z: at.z, r, until: arena.time + lasts + LAST_TICK, next: arena.time + CLOUD_STEP, damage });
  tell(arena, what, at, r, lasts);
}

/** Hides whoever stands in it. `by` and `slows`: enemies are that much slower in it. */
export function smoke(arena: Arena, by: Source, at: { x: number; z: number }, r: number, lasts: number, slows: number) {
  arena.clouds.push({ what: 'smoke', by, x: at.x, z: at.z, r, until: arena.time + lasts, next: Infinity, damage: 0, slow: slows });
  tell(arena, 'smoke', at, r, lasts);
}

const tell = (arena: Arena, what: CloudKind, { x, z }: { x: number; z: number }, r: number, lasts: number) =>
  arena.emit({ e: 'cloud', what, x, z, r, lasts }, { x, z });

export function tickClouds(arena: Arena) {
  arena.clouds = arena.clouds.filter((c) => c.until > arena.time);
  for (const c of arena.clouds) {
    if (c.slow) for (const u of arena.enemiesWithin(c.by, c.x, c.z, c.r)) slow(arena, u, c.slow, 0.2);
    if (arena.time < c.next) continue;
    c.next += CLOUD_STEP;
    for (const u of arena.enemiesWithin(c.by, c.x, c.z, c.r)) hurt(arena, u, c.damage * CLOUD_STEP, { type: 'magic', by: c.by });
  }
}
