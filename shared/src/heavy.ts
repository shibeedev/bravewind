import type { Worn } from './items.ts';

export interface HeavyDef {
  /** Damage of one blow at level 1, the same for every class. */
  damage: number;
  /** Seconds between two blows, and from the start of one until it lands. */
  pace: number;
  lands: number;
  /** Middle of the blow in front of the body, and how far it hits around that. */
  ahead: number;
  range: number;
  /** Half of the angle it covers. */
  arc: number;
  /** Metres it throws back. */
  push: number;
}

/** Melee weapons for two hands: they replace the basic attack of any class with few, hard blows. */
export const HEAVY = {
  greatsword: { damage: 30, pace: 1.1, lands: 0.42, ahead: 0, range: 2.8, arc: Math.PI / 2, push: 0.5 },
  warhammer: { damage: 42, pace: 1.5, lands: 0.6, ahead: 1.5, range: 1.8, arc: Math.PI, push: 1 },
} as const satisfies Record<string, HeavyDef>;
export type HeavyId = keyof typeof HEAVY;

export const heavyOf = (worn: Worn): HeavyId | null => (worn[0] === 'greatsword' || worn[0] === 'warhammer' ? worn[0] : null);
