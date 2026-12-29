import type { Worn } from './items.ts';

export interface GunDef {
  /** Damage of one bullet at level 1, the same for every class. */
  damage: number;
  /** Seconds between two bullets. */
  pace: number;
  range: number;
  magazine: number;
  /** Seconds to load a full magazine. */
  reload: number;
  /** How far off, in radians, a bullet may fly at the end of a long burst. */
  spread: number;
}

/** Weapons that turn the basic attack of any class into bullets. */
export const GUNS = {
  ak: { damage: 5, pace: 1 / 8, range: 11, magazine: 30, reload: 2.5, spread: 0.17 },
  pistol: { damage: 11, pace: 1 / 3, range: 10, magazine: 10, reload: 1.5, spread: 0 },
} as const satisfies Record<string, GunDef>;
export type GunId = keyof typeof GUNS;

export const GUN_RULES = {
  /** Loads by itself after this long without a shot. */
  idleReload: 2,
  /** Bullets in a row until the spread is as wide as it gets, and the pause that calms it. */
  widestAfter: 14,
  calm: 0.35,
  /** Speed while firing. */
  speed: 2.8,
} as const;

export const gunOf = (worn: Worn): GunId | null => (worn[0] === 'ak' || worn[0] === 'pistol' ? worn[0] : null);
