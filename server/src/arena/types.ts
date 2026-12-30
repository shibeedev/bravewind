import type {
  Body, CastSlot, ClassId, FoundSkillId, GameEvent, InputMessage, Look, LootRef, MonsterId, MonsterPose, Notice, ShotKind,
  UltimateId, Worn,
} from '@arena/shared';

export type DotKind = 'burn' | 'bleed';
export interface Dot {
  kind: DotKind;
  by: Source;
  perSecond: number;
  until: number;
  next: number;
}

interface UnitBase extends Body {
  id: number;
  /** Body radius. */
  r: number;
  /** Facing, radians. */
  a: number;
  health: number;
  maxHealth: number;
  dead: boolean;
  slowUntil: number;
  stunUntil: number;
  dots: Dot[];
}

export interface Player extends UnitBase {
  kind: 'player';
  /** Character code on the chain. Never sent to other players. */
  code: string;
  cls: ClassId;
  name: string;
  look: Look;
  joinedAt: number;
  level: number;
  xp: number;
  money: bigint;
  /** When the current amount was reached: the earlier one is shown on a tie. */
  moneySince: number;
  worn: Worn;
  found: [FoundSkillId | null, FoundSkillId | null];
  ultimate: UltimateId | null;
  /** Times at which each skill is ready again. */
  ready: [number, number, number, number];
  inputs: InputMessage[];
  ack: number;
  /** Steps the player may still take: refilled in real time, so nobody can move faster. */
  allowance: number;
  aim: { x: number; z: number };
  running: boolean;
  connected: boolean;
  awaySince: number;
  immortalUntil: number;
  bonusUntil: number;
  shield: number;
  shieldUntil: number;
  mendUntil: number;
  berserkUntil: number;
  /** Slowed down by an own attack or cast until then. */
  busyUntil: number;
  /** May not start another attack or skill until then. */
  lockUntil: number;
  attackAt: number;
  chain: number;
  chainUntil: number;
  stormHits: number;
  lastFight: number;
  dash: { until: number; hit: Set<number> } | null;
  potions: number;
  drinkUntil: number;
  /** The gun, when one is worn. `loadedAt` is 0 unless it is being loaded. */
  ammo: number;
  loadedAt: number;
  shotAt: number;
  /** Bullets fired in a row. */
  burst: number;
  /** Walks slower and looks where it shoots until then. */
  firingUntil: number;
  /** Seen until then although it hides. */
  shownUntil: number;
  leaving: number;
  /** Where the player was a step ago, for standing still in the exit. */
  stood: { x: number; z: number };
  noticeAt: number;
  warnedAt: number;
  notices: Notice[];
}

export interface Monster extends UnitBase {
  kind: 'monster';
  type: MonsterId;
  camp: number;
  homeX: number;
  homeZ: number;
  /** Fights for this player. */
  owner: Player | null;
  /** Share of the owner's attack a pet deals. */
  share: number;
  bomb: boolean;
  target: Player | Monster | null;
  pose: MonsterPose;
  speed: number;
  timer: number;
  rest: number;
  side: number;
  charge: { a: number; hit: boolean } | null;
  expires: number;
  /** Boss only: when each of its moves is ready. */
  callAt: number;
  spitAt: number;
}

export type Unit = Player | Monster;
/** Who caused something: decides who gets the kill. Null is a monster or the world. */
export type Source = Player | null;

export interface Shot {
  id: number;
  kind: ShotKind;
  by: Player;
  x: number;
  z: number;
  a: number;
  speed: number;
  left: number;
  hit: Set<number>;
  /** Damage of a bullet, from the moment it was fired. */
  power: number;
}

export interface Cloud {
  what: 'poison' | 'smoke';
  by: Source;
  x: number;
  z: number;
  r: number;
  until: number;
  next: number;
  damage: number;
}

export interface Loot {
  id: number;
  ref: LootRef;
  x: number;
  z: number;
  expires: number;
  /** Chest only. */
  inside: LootRef[];
  /** Money only: the character that dropped it. */
  from: string;
  amount: bigint;
}

/** An event with the place it can be seen from. `who` hides it together with that player. */
export interface SeenEvent {
  event: GameEvent;
  x: number;
  z: number;
  who: Player | null;
  /** The two players who may read the amount of a hit. */
  readers?: [Player | null, Player | null];
}

export type Leave = 'killed' | 'fell' | 'extracted' | 'late' | 'disconnected';

/** Money movements, in the order they happen. The match itself never waits for them. */
export interface Ledger {
  kill(killer: string, victim: string): void;
  fall(victim: string): void;
  pick(from: string, to: string): void;
  extract(who: string): void;
}

export interface PendingCast {
  slot: CastSlot;
  ax: number;
  az: number;
}
