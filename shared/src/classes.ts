export const CLASS_IDS = ['warrior', 'archer', 'mage'] as const;
export type ClassId = (typeof CLASS_IDS)[number];
export const LOOKS = ['male', 'female'] as const;
export type Look = (typeof LOOKS)[number];

export interface ClassDef {
  name: string;
  weapon: string;
  summary: string;
  health: number;
  damage: number;
  /** Seconds between two basic attacks. */
  pace: number;
  /** Reach of the basic attack. */
  range: number;
  passive: { name: string; text: string };
  /** Id of the class skill in SKILLS. */
  active: 'dashSlash' | 'piercingArrow' | 'fireball';
}

export const CLASSES: Record<ClassId, ClassDef> = {
  warrior: {
    name: 'Warrior',
    weapon: 'Sword',
    summary: 'A chain of three sword cuts that hits everything in front.',
    health: 220,
    damage: 12,
    pace: 0.5,
    range: 2,
    passive: { name: 'Bloodthirst', text: 'Basic attacks heal you for 5% of the damage they deal.' },
    active: 'dashSlash',
  },
  archer: {
    name: 'Archer',
    weapon: 'Bow',
    summary: 'Single arrows that reach farther than anything else.',
    health: 160,
    damage: 14,
    pace: 0.7,
    range: 10,
    passive: { name: 'Hawkeye', text: 'Deal 20% more damage to targets more than 7 m away.' },
    active: 'piercingArrow',
  },
  mage: {
    name: 'Mage',
    weapon: 'Staff',
    summary: 'Magic orbs with a small blast.',
    health: 160,
    damage: 16,
    pace: 0.8,
    range: 8,
    passive: { name: 'Arcane Flow', text: 'Using a skill takes 1 second off the cooldown of all your others.' },
    active: 'fireball',
  },
};

export const PASSIVES = {
  bloodthirst: 0.05,
  hawkeyeBonus: 0.2,
  hawkeyeRange: 7,
  arcaneFlowSeconds: 1,
  /** Blast of the mage's basic orb. */
  orbBlast: 1,
} as const;
