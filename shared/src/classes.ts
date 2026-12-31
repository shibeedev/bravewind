export const CLASS_IDS = ['warrior', 'archer', 'mage', 'assassin'] as const;
export type ClassId = (typeof CLASS_IDS)[number];

/** Armor stops physical damage, resistance stops magic. There is nothing else. */
export type DamageType = 'physical' | 'magic';

/** What a fighter is made of besides health. */
export interface Stats {
  /** 100% of a physical and of a magic skill. */
  physical: number;
  magic: number;
  armor: number;
  resist: number;
  /** How much armor and resistance of a target do not count. */
  armorPierce: number;
  resistPierce: number;
  /** Basic attacks per second. */
  speed: number;
}

export interface ClassDef {
  name: string;
  weapon: string;
  summary: string;
  health: number;
  /** At level 1 and without gear. */
  stats: Stats;
  /** What the own weapon deals: 100% of that damage with each hit. */
  attack: DamageType;
  /** Reach of the basic attack. */
  range: number;
  passive: { name: string; text: string };
  /** Id of the class skill in SKILLS. None of them has anything to do with the weapon in the hand. */
  active: 'bullRush' | 'falconDive' | 'fireball' | 'vanish';
}

const stats = (physical: number, magic: number, armor: number, resist: number, armorPierce: number, pace: number): Stats => ({
  physical, magic, armor, resist, armorPierce, resistPierce: 0, speed: 1 / pace,
});

export const CLASSES: Record<ClassId, ClassDef> = {
  warrior: {
    name: 'Warrior',
    weapon: 'Sword',
    summary: 'A chain of three sword cuts that hits everything in front.',
    health: 220,
    stats: stats(12, 8, 20, 10, 0, 0.5),
    attack: 'physical',
    range: 2,
    passive: { name: 'Bloodthirst', text: 'Basic attacks heal you for 5% of the damage they deal.' },
    active: 'bullRush',
  },
  archer: {
    name: 'Archer',
    weapon: 'Bow',
    summary: 'Single arrows that reach farther than anything else.',
    health: 160,
    stats: stats(14, 8, 10, 10, 0, 0.7),
    attack: 'physical',
    range: 10,
    passive: { name: 'Hawkeye', text: 'Deal 20% more damage to targets more than 7 m away.' },
    active: 'falconDive',
  },
  mage: {
    name: 'Mage',
    weapon: 'Staff',
    summary: 'Magic orbs with a small blast.',
    health: 160,
    stats: stats(8, 16, 5, 20, 0, 0.8),
    attack: 'magic',
    range: 8,
    passive: { name: 'Arcane Flow', text: 'Using a skill takes 1 second off the cooldown of all your others.' },
    active: 'fireball',
  },
  assassin: {
    name: 'Assassin',
    weapon: 'Twin Daggers',
    summary: 'Rapid stabs at the nearest target in front.',
    health: 150,
    stats: stats(11, 8, 10, 10, 10, 0.42),
    attack: 'physical',
    range: 1.7,
    passive: { name: 'Backstab', text: 'Deal 25% more damage when you strike from behind.' },
    active: 'vanish',
  },
};

export const PASSIVES = {
  bloodthirst: 0.05,
  hawkeyeBonus: 0.2,
  hawkeyeRange: 7,
  arcaneFlowSeconds: 1,
  /** Blast of the mage's basic orb. */
  orbBlast: 1,
  backstabBonus: 0.25,
  /** Radians off the target's back that still count as behind it. */
  backstabArc: Math.PI / 3,
} as const;

/** Share of the damage that is left after armor or resistance. */
export const leftAfter = (guard: number, pierce: number) => 100 / (100 + Math.max(0, guard - pierce));
