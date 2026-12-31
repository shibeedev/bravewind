export const MONSTER_IDS = ['zombie', 'elite', 'bloater', 'hound', 'boss'] as const;
export type MonsterId = (typeof MONSTER_IDS)[number];

export interface MonsterDef {
  name: string;
  health: number;
  damage: number;
  armor: number;
  resist: number;
  speed: number;
  /** Body radius. */
  size: number;
  /** Distance from which it starts an attack. */
  reach: number;
  xp: number;
  /** Chances to drop an item or skill, and an ultimate. */
  drop: number;
  ultimate: number;
  /** Notices players this close, and gives up when they are this far away. */
  notice: number;
  giveUp: number;
}

export const MONSTERS: Record<MonsterId, MonsterDef> = {
  zombie: {
    name: 'Zombie',
    health: 70,
    damage: 10,
    armor: 0,
    resist: 0,
    speed: 1.9,
    size: 0.42,
    reach: 1.7,
    xp: 20,
    drop: 0.14,
    ultimate: 0,
    notice: 8,
    giveUp: 13,
  },
  hound: {
    name: 'Feral Hound',
    health: 60,
    damage: 13,
    armor: 0,
    resist: 0,
    speed: 5,
    size: 0.45,
    reach: 6.5,
    xp: 25,
    drop: 0.14,
    ultimate: 0,
    notice: 10,
    giveUp: 16,
  },
  bloater: {
    name: 'Bloater',
    health: 160,
    damage: 45,
    armor: 0,
    resist: 25,
    speed: 1.2,
    size: 0.75,
    reach: 1.9,
    xp: 40,
    drop: 0.45,
    ultimate: 0,
    notice: 8,
    giveUp: 13,
  },
  elite: {
    name: 'Elite Zombie',
    health: 190,
    damage: 22,
    armor: 25,
    resist: 0,
    speed: 4,
    size: 0.5,
    reach: 2,
    xp: 60,
    drop: 0.5,
    ultimate: 0.08,
    notice: 10,
    giveUp: 16,
  },
  boss: {
    name: 'Bloater King',
    health: 1500,
    damage: 38,
    armor: 30,
    resist: 30,
    speed: 1.7,
    size: 1.4,
    reach: 3.6,
    xp: 320,
    drop: 1,
    ultimate: 1,
    notice: 12,
    giveUp: 20,
  },
};

export const MONSTER_EFFECTS = {
  bloaterSwell: 1.2,
  bloaterBlast: 2.9,
  /** Poison of a burst bloater, per second. */
  cloudDamage: 6,
  cloudSeconds: 3,
  cloudRadius: 2.2,
  bossSlam: 4.2,
  bossStun: 1,
  bossBlast: 6,
  bossBlastDelay: 3,
  bossBlastDamage: 70,
  bossCalls: 3,
} as const;
