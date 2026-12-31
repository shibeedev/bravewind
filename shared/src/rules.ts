/** Rules of a room, in seconds and metres. */
export const RULES = {
  roomSize: 10,
  playersToStart: 2,
  immortalSeconds: 180,
  bonusXpSeconds: 300,
  bonusXp: 0.5,
  /** How long a lost connection keeps its character. */
  reconnectSeconds: 120,
  /** How long a fighter may stay, counted from the stake, and when it is told so. The contract waits half an hour longer. */
  staySeconds: 5400,
  stayWarnSeconds: 300,
  /** Whoever waits this long for a rival gets the stake back, so nobody starts a match with no time left. */
  waitSeconds: 4800,
  /** Whoever waited this long alone is told that a bot comes, and this much later it joins. */
  botAfterSeconds: 20,
  botJoinsSeconds: 10,
  exitRotateSeconds: 180,
  extractSeconds: 10,
  exitRadius: 2.4,
  feeBps: 500,
  stakeXlm: 10,
  /** Farther than this nothing about another player is sent. */
  sight: 18,
  pickupRadius: 1.8,
  maxLevel: 10,
  ultimateLevel: 6,
  growthPerLevel: 0.05,
  foundSkillSlots: 2,
  /** Chance that a skill or ultimate a monster drops is one its killer carries and can still upgrade. */
  sameSkill: 0.5,
  monsterRespawnSeconds: 60,
  bossRespawnSeconds: 300,
  /** Attacking or being hit gives away whoever hides, for this long. */
  shownSeconds: 1.5,
  /** Chance of a chest in each house when the match starts, and of a second thing in it. */
  crateChance: 0.6,
  crateSecond: 0.5,
  /** What is in it: a weapon, a book of a skill, and otherwise a potion. */
  crateWeapon: 0.4,
  crateSkill: 0.25,
  runSpeed: 4.4,
  /** Speed while a skill is being cast or an attack swings. */
  castSpeed: 1.4,
} as const;

/** One step of movement. The browser predicts with the same step the server uses. */
export const STEP = 1 / 30;
export const SNAPSHOT_EVERY = 2;

/** XP needed to go from `level` to the next one. */
export const xpForNext = (level: number) => 40 + 30 * (level - 1);
