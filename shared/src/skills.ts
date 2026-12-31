import type { DamageType } from './classes.ts';

/**
 * Every skill of the game. Damage is a share of the physical or magic damage of the caster: 2 means 200%.
 */
export interface SkillDef {
  name: string;
  text: string;
  /** Null for skills that hurt nobody. */
  type: DamageType | null;
  cooldown: number;
  /** How far from the caster it can be aimed or reaches. */
  range: number;
  /** Radius of the area it hits. */
  radius: number;
  damage: number;
  /** Seconds the effect lasts. */
  lasts: number;
  /** Seconds the caster is slowed down while casting. */
  cast: number;
  /** What an upgrade adds to: damage, healing and shield, or how long it lasts, or how far it reaches. */
  grows: 'power' | 'lasts' | 'range';
  /** What the last upgrade brings on top. */
  last: string;
}

const skill = (name: string, type: DamageType | null, text: string, cooldown: number, rest: Partial<SkillDef>): SkillDef => ({
  name,
  text,
  type,
  cooldown,
  range: 0,
  radius: 0,
  damage: 0,
  lasts: 0,
  cast: 0.3,
  grows: 'power',
  last: '',
  ...rest,
});

export const CLASS_SKILLS = {
  bullRush: skill('Bull Rush', 'physical', 'Charge 4 m where you aim. Rams everything on the way for 150% and throws it back.', 6, {
    range: 4,
    radius: 1.2,
    damage: 1.5,
    cast: 0.25,
  }),
  falconDive: skill('Falcon Dive', 'physical', 'A falcon dives 12 m straight ahead, through every target, for 160%.', 6, {
    range: 12,
    damage: 1.6,
  }),
  fireball: skill('Fireball', 'magic', 'Reaches 9 m, blasts 2 m for 140% and burns for 30% more over 3 seconds.', 6, {
    range: 9,
    radius: 2,
    damage: 1.4,
    lasts: 3,
  }),
  vanish: skill('Vanish', 'physical', 'Unseen and 30% faster for 2 seconds. Your first basic hit within 3 seconds deals 120% more.', 8, {
    damage: 1.2,
    lasts: 2,
    cast: 0,
  }),
} as const;

export const FOUND_SKILLS = {
  fireBomb: skill('Fire Bomb', 'magic', 'Throw it up to 8 m. Blasts 3.4 m for 200%.', 10, {
    range: 8,
    radius: 3.4,
    damage: 2,
    last: 'The ground burns for 3 seconds, 20% each second.',
  }),
  lightning: skill('Lightning', 'magic', 'Three bolts strike one spot up to 8 m away within a second, 180% in total.', 10, {
    range: 8,
    radius: 1.4,
    damage: 1.8,
    lasts: 1,
    last: 'Two more bolts, as strong as the others.',
  }),
  frostBeam: skill('Frost Beam', 'magic', 'A 9.5 m beam for 1.5 seconds, 150% in total. Slows by 50% for 2 seconds.', 12, {
    range: 9.5,
    radius: 0.9,
    damage: 1.5,
    lasts: 1.5,
    cast: 1.5,
    last: 'Whoever stays in it for a second is frozen for 1 second.',
  }),
  poisonRing: skill('Poison Ring', 'magic', 'Spreads 7.5 m around you for 80% and leaves a 4 second cloud for 80% more.', 14, {
    range: 0,
    radius: 7.5,
    damage: 0.8,
    lasts: 4,
    cast: 0.5,
    last: 'The cloud grows from 3 m to 5 m.',
  }),
  walkingBomb: skill('Walking Bomb', 'magic', 'A small bloater walks where you aim and blasts 3 m for 220% after 3 seconds.', 18, {
    radius: 3,
    damage: 2.2,
    lasts: 3,
    last: 'Leaves a poison cloud for 4 seconds, 15% each second.',
  }),
  lifeDrain: skill('Life Drain', 'magic', 'Drains the target nearest to your aim within 7 m: 140% over 2 seconds, half of it heals you.', 14, {
    range: 7,
    damage: 1.4,
    lasts: 2,
    last: 'Drains a second target too.',
  }),
  witheringCurse: skill('Withering Curse', 'magic', 'Blasts 2.5 m up to 8 m away for 90%. Takes 20 armor and 20 resistance for 5 seconds.', 14, {
    range: 8,
    radius: 2.5,
    damage: 0.9,
    lasts: 5,
    last: 'The cursed heal only half as much.',
  }),
  groundSlam: skill('Ground Slam', 'physical', 'Deals 100% within 3 m, knocks back and stuns for 1 second.', 14, {
    radius: 3,
    damage: 1,
    lasts: 1,
    cast: 0.4,
    last: 'A second slam after 0.6 seconds for 50%.',
  }),
  grapplingHook: skill('Grappling Hook', 'physical', 'Hooks the first target within 8 m for 60% and pulls it to you.', 12, {
    range: 8,
    damage: 0.6,
    last: 'Whoever is pulled is stunned for 0.8 seconds.',
  }),
  callHound: skill('Call Hound', 'physical', 'A feral hound fights for you for 8 seconds. Each bite deals 40%.', 20, {
    damage: 0.4,
    lasts: 8,
    last: 'Two hounds come.',
  }),
  rollingBoulder: skill('Rolling Boulder', 'physical', 'A boulder rolls 10 m over every target for 170% and throws them back.', 12, {
    range: 10,
    radius: 0.9,
    damage: 1.7,
    last: 'Whoever it runs over is stunned for 0.8 seconds.',
  }),
  bearTrap: skill('Bear Trap', 'physical', 'Lies at your feet for 40 seconds. The first to step in takes 150% and cannot walk for 1.5 seconds.', 14, {
    radius: 0.6,
    damage: 1.5,
    lasts: 40,
    last: 'Two of your traps can lie out at once.',
  }),
  whirlingBlades: skill('Whirling Blades', 'physical', 'Three blades circle you for 5 seconds and cut everyone within 2.2 m for 45% each second.', 16, {
    radius: 2.2,
    damage: 0.45,
    lasts: 5,
    cast: 0,
    last: 'Two more blades: 70% each second.',
  }),
  blink: skill('Blink', null, 'Jump 5 m where you aim, but never through a house.', 8, {
    range: 5,
    cast: 0,
    grows: 'range',
    last: 'Jump once more within 3 seconds.',
  }),
  stoneShield: skill('Stone Shield', null, 'Stones absorb damage worth 30% of your full health for 4 seconds.', 14, {
    radius: 3,
    lasts: 4,
    cast: 0,
    last: 'When it ends the stones burst 3 m for 100%.',
  }),
  mend: skill('Mend', null, 'Heal 30% of your full health over 4 seconds. Getting hit stops it.', 18, {
    lasts: 4,
    last: 'Getting hit no longer stops it.',
  }),
  smokeScreen: skill('Smoke Screen', null, 'A 3 m cloud for 4 seconds. Nobody outside sees who is inside.', 18, {
    radius: 3,
    lasts: 4,
    cast: 0,
    grows: 'lasts',
    last: 'Enemies in the smoke are 40% slower.',
  }),
  warCry: skill('War Cry', null, 'Attack 35% faster for 5 seconds.', 16, {
    lasts: 5,
    cast: 0,
    grows: 'lasts',
    last: 'You also run 20% faster.',
  }),
} as const;

export const ULTIMATES = {
  skyfall: skill('Skyfall', 'physical', 'Leap up to 8 m and crash down: 350% within 4 m and a 1 second stun.', 45, {
    range: 8,
    radius: 4,
    damage: 3.5,
    lasts: 1,
    cast: 0.7,
    last: 'The ground breaks again after 0.8 seconds for 100%.',
  }),
  earthsplitter: skill('Earthsplitter', 'physical', 'The ground splits 12 m ahead, 2.4 m wide: 320% and a 1.2 second stun.', 45, {
    range: 12,
    radius: 1.2,
    damage: 3.2,
    lasts: 1.2,
    cast: 0.5,
    last: 'Two more cracks to the sides for 160% each.',
  }),
  thunderstorm: skill('Thunderstorm', 'magic', 'For 5 seconds a bolt hits every target within 6 m each second for 60%.', 60, {
    radius: 6,
    damage: 0.6,
    lasts: 5,
    last: 'Each bolt slows by 30% for 1 second.',
  }),
  meteorShower: skill('Meteor Shower', 'magic', 'Eight meteors fall within 4 seconds, 5 m around a spot up to 10 m away. Each blasts 2 m for 90%.', 55, {
    range: 10,
    radius: 5,
    damage: 0.9,
    lasts: 4,
    cast: 0.5,
    last: 'Where they fall the ground burns for 2 seconds, 20% each second.',
  }),
  gravityWell: skill('Gravity Well', 'magic', 'Pulls everyone within 6 m to a spot up to 8 m away for 2.5 seconds, then blasts 3 m for 250%.', 55, {
    range: 8,
    radius: 6,
    damage: 2.5,
    lasts: 2.5,
    cast: 0.5,
    last: 'The blast stuns for 1 second.',
  }),
  berserk: skill('Berserk', null, 'For 8 seconds: 40% faster, 30% more damage, and nothing slows or stuns you.', 60, {
    lasts: 8,
    cast: 0,
    grows: 'lasts',
    last: 'Every kill adds 2 seconds.',
  }),
} as const;

export const SKILLS = { ...CLASS_SKILLS, ...FOUND_SKILLS, ...ULTIMATES };
export type SkillId = keyof typeof SKILLS;
export type FoundSkillId = keyof typeof FOUND_SKILLS;
export type UltimateId = keyof typeof ULTIMATES;
export const FOUND_SKILL_IDS = Object.keys(FOUND_SKILLS) as FoundSkillId[];
export const ULTIMATE_IDS = Object.keys(ULTIMATES) as UltimateId[];

/** Finding a skill again makes it better: how often, and what each time adds and takes off the cooldown. */
export const UPGRADES = {
  found: { most: 3, gain: 0.2, sooner: 0.05 },
  ultimate: { most: 2, gain: 0.25, sooner: 0.1 },
} as const;
export const upgradesOf = (id: SkillId) => (id in ULTIMATES ? UPGRADES.ultimate : UPGRADES.found);

/** Shares of health, speed and damage that the skills above change. */
export const EFFECTS = {
  slow: 0.5,
  slowSeconds: 2,
  burnShare: 0.3,
  cloudRadius: 3,
  shieldShare: 0.3,
  mendShare: 0.3,
  berserkSpeed: 0.4,
  berserkDamage: 0.3,
  vanishSpeed: 0.3,
  /** How long after vanishing the first hit is still harder. */
  ambushSeconds: 1,
  drainHeal: 0.5,
  drainBreaks: 9,
  curseGuard: 20,
  trapHold: 1.5,
  trapSeen: 3,
  haste: 0.35,
  wellBlast: 3,
  meteors: 8,
  meteorBlast: 2,
} as const;

/** What the last upgrades add. */
export const LAST = {
  fireSeconds: 3,
  fireShare: 0.2,
  bolts: 2,
  frozenAfter: 1,
  frozenSeconds: 1,
  cloudRadius: 5,
  bombCloudSeconds: 4,
  bombCloudShare: 0.15,
  withered: 0.5,
  slamAfter: 0.6,
  slamShare: 0.5,
  hookStun: 0.8,
  boulderStun: 0.8,
  bladesDamage: 0.7,
  blinkSeconds: 3,
  stonesDamage: 1,
  smokeSlow: 0.4,
  crySpeed: 0.2,
  skyfallAfter: 0.8,
  skyfallDamage: 1,
  crackAngle: 0.5,
  crackDamage: 1.6,
  stormSlow: 0.3,
  stormSlowSeconds: 1,
  meteorFireSeconds: 2,
  wellStun: 1,
  berserkSeconds: 2,
} as const;
