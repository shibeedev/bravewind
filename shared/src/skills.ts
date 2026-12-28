/**
 * Every skill of the game. Damage is a share of one basic attack of the caster: 2 means 200%.
 */
export interface SkillDef {
  name: string;
  text: string;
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
}

const skill = (name: string, text: string, cooldown: number, rest: Partial<SkillDef>): SkillDef => ({
  name,
  text,
  cooldown,
  range: 0,
  radius: 0,
  damage: 0,
  lasts: 0,
  cast: 0.3,
  ...rest,
});

export const CLASS_SKILLS = {
  dashSlash: skill('Dash Slash', 'Dash 4 m where you aim and cut everything on the way for 150%.', 6, {
    range: 4,
    radius: 1.2,
    damage: 1.5,
    cast: 0.25,
  }),
  piercingArrow: skill('Piercing Arrow', 'An arrow that flies 12 m through every target for 160%.', 6, {
    range: 12,
    damage: 1.6,
  }),
  fireball: skill('Fireball', 'Reaches 9 m, blasts 2 m for 140% and burns for 30% more over 3 seconds.', 6, {
    range: 9,
    radius: 2,
    damage: 1.4,
    lasts: 3,
  }),
} as const;

export const FOUND_SKILLS = {
  fireBomb: skill('Fire Bomb', 'Throw it up to 8 m. Blasts 3.4 m for 200%.', 10, {
    range: 8,
    radius: 3.4,
    damage: 2,
  }),
  lightning: skill('Lightning', 'Three bolts strike one spot up to 8 m away within a second, 180% in total.', 10, {
    range: 8,
    radius: 1.4,
    damage: 1.8,
    lasts: 1,
  }),
  frostBeam: skill('Frost Beam', 'A 9.5 m beam for 1.5 seconds, 150% in total. Slows by 50% for 2 seconds.', 12, {
    range: 9.5,
    radius: 0.9,
    damage: 1.5,
    lasts: 1.5,
    cast: 1.5,
  }),
  poisonRing: skill('Poison Ring', 'Spreads 7.5 m around you for 80% and leaves a 4 second cloud for 80% more.', 14, {
    range: 0,
    radius: 7.5,
    damage: 0.8,
    lasts: 4,
    cast: 0.5,
  }),
  groundSlam: skill('Ground Slam', 'Deals 100% within 3 m, knocks back and stuns for 1 second.', 14, {
    radius: 3,
    damage: 1,
    lasts: 1,
    cast: 0.4,
  }),
  blink: skill('Blink', 'Jump 5 m where you aim, but never through a house.', 8, { range: 5, cast: 0 }),
  stoneShield: skill('Stone Shield', 'Stones absorb damage worth 30% of your full health for 4 seconds.', 14, {
    lasts: 4,
    cast: 0,
  }),
  mend: skill('Mend', 'Heal 30% of your full health over 4 seconds. Getting hit stops it.', 18, { lasts: 4 }),
  smokeScreen: skill('Smoke Screen', 'A 3 m cloud for 4 seconds. Nobody outside sees who is inside.', 18, {
    radius: 3,
    lasts: 4,
    cast: 0,
  }),
  grapplingHook: skill('Grappling Hook', 'Hooks the first target within 8 m for 60% and pulls it to you.', 12, {
    range: 8,
    damage: 0.6,
  }),
  callHound: skill('Call Hound', 'A feral hound fights for you for 8 seconds. Each bite deals 40%.', 20, {
    damage: 0.4,
    lasts: 8,
  }),
  walkingBomb: skill('Walking Bomb', 'A small bloater walks where you aim and blasts 3 m for 220% after 3 seconds.', 18, {
    radius: 3,
    damage: 2.2,
    lasts: 3,
  }),
} as const;

export const ULTIMATES = {
  skyfall: skill('Skyfall', 'Leap up to 8 m and crash down: 350% within 4 m and a 1 second stun.', 45, {
    range: 8,
    radius: 4,
    damage: 3.5,
    lasts: 1,
    cast: 0.7,
  }),
  thunderstorm: skill('Thunderstorm', 'For 5 seconds a bolt hits every target within 6 m each second for 60%.', 60, {
    radius: 6,
    damage: 0.6,
    lasts: 5,
  }),
  berserk: skill('Berserk', 'For 8 seconds: 40% faster, 30% more damage, and nothing slows or stuns you.', 60, {
    lasts: 8,
    cast: 0,
  }),
} as const;

export const SKILLS = { ...CLASS_SKILLS, ...FOUND_SKILLS, ...ULTIMATES };
export type SkillId = keyof typeof SKILLS;
export type FoundSkillId = keyof typeof FOUND_SKILLS;
export type UltimateId = keyof typeof ULTIMATES;
export const FOUND_SKILL_IDS = Object.keys(FOUND_SKILLS) as FoundSkillId[];
export const ULTIMATE_IDS = Object.keys(ULTIMATES) as UltimateId[];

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
} as const;
