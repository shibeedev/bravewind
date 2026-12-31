/**
 * What travels between the browser and the match server. The server builds every snapshot for one
 * viewer, so nothing in here may tell more than that viewer is allowed to know.
 */
import type { ClassId, Stats } from './classes.ts';
import type { ItemId, Worn } from './items.ts';
import type { Look } from './looks.ts';
import type { MonsterId } from './monsters.ts';
import type { FoundSkillId, SkillId, UltimateId } from './skills.ts';

/** Sent every step. `q` counts up by one. */
export interface InputMessage {
  q: number;
  mx: number;
  mz: number;
  /** Where the cursor points on the ground. */
  ax: number;
  az: number;
  attack: boolean;
}

/** 0 class skill, 1 and 2 found skills, 3 ultimate. */
export type CastSlot = 0 | 1 | 2 | 3;
export interface CastMessage {
  slot: CastSlot;
  ax: number;
  az: number;
}

export type LootRef =
  | { kind: 'item'; id: ItemId }
  | { kind: 'skill'; id: FoundSkillId }
  | { kind: 'ultimate'; id: UltimateId }
  | { kind: 'potion' }
  | { kind: 'money' }
  /** Gear of a fallen player. */
  | { kind: 'chest' }
  /** A chest that was in a house from the start. */
  | { kind: 'crate' };

/** How hurt somebody looks. The exact health of others is never sent. */
export type Wound = 0 | 1 | 2 | 3;

export const FLAG = {
  shield: 1,
  berserk: 2,
  slowed: 4,
  stunned: 8,
  burning: 16,
  immortal: 32,
  leaving: 64,
  mending: 128,
  reloading: 256,
  cursed: 512,
  rooted: 1024,
  hasted: 2048,
  blades: 4096,
  moreBlades: 8192,
  vanished: 16384,
} as const;

/** Another player in sight. No money and no level in here. */
export interface PlayerView {
  id: number;
  name: string;
  cls: ClassId;
  look: Look;
  x: number;
  z: number;
  /** Facing, radians. */
  a: number;
  run: boolean;
  worn: Worn;
  wound: Wound;
  flags: number;
}

export type MonsterPose = 'idle' | 'walk' | 'wind' | 'charge' | 'swell' | 'dead';
export interface MonsterView {
  id: number;
  kind: MonsterId;
  x: number;
  z: number;
  a: number;
  speed: number;
  pose: MonsterPose;
  wound: Wound;
  flags: number;
  /** Fights for a player, or is a walking bomb. */
  ally: boolean;
  small: boolean;
}

export interface LootView {
  id: number;
  ref: LootRef;
  x: number;
  z: number;
}

/** A Bear Trap on the ground. Only its owner sees it from afar. */
export interface TrapView {
  id: number;
  x: number;
  z: number;
  mine: boolean;
}

export interface SelfView {
  id: number;
  x: number;
  z: number;
  vx: number;
  vz: number;
  a: number;
  /** Current speed, for the browser's prediction. */
  speed: number;
  health: number;
  maxHealth: number;
  shield: number;
  level: number;
  xp: number;
  xpNext: number;
  /** Money held, in stroops, as text. */
  money: string;
  worn: Worn;
  skills: [SkillId, FoundSkillId | null, FoundSkillId | null, UltimateId | null];
  /** How often each skill has been upgraded. */
  upgrades: [number, number, number, number];
  stats: Stats;
  /** Seconds left for each skill, and the full cooldown. */
  cooldowns: [number, number, number, number];
  full: [number, number, number, number];
  flags: number;
  immortalFor: number;
  bonusFor: number;
  /** Seconds stood in the open exit, or -1. */
  leaving: number;
  potions: number;
  /** Bullets left and seconds until the magazine is full again, or 0. */
  gun: { ammo: number; loading: number } | null;
  /** In a house or in tall grass, and nobody outside can see it. */
  hidden: boolean;
}

/** Things that happened, for the browser to draw. Positions are rounded. */
export type GameEvent =
  | { e: 'swing'; id: number; n: number; a: number }
  | { e: 'shoot'; id: number; shot: ShotKind; x: number; z: number; a: number; speed: number; reach: number }
  | { e: 'shotEnd'; shot: number; x: number; z: number; hit: boolean }
  | { e: 'cast'; id: number; skill: SkillId; x: number; z: number; a: number }
  | { e: 'hurt'; id: number; amount: number; a: number; mine: boolean }
  | { e: 'heal'; id: number; amount: number }
  | { e: 'die'; id: number; x: number; z: number }
  | { e: 'blast'; what: BlastKind; x: number; z: number; r: number }
  | { e: 'bolt'; x: number; z: number; from?: number }
  | { e: 'cloud'; what: CloudKind; x: number; z: number; r: number; lasts: number }
  | { e: 'warn'; x: number; z: number; r: number; lasts: number }
  | { e: 'hook'; id: number; x: number; z: number }
  /** Life flows from one unit to another, for a moment. */
  | { e: 'drain'; id: number; to: number }
  | { e: 'crack'; x: number; z: number; a: number; long: number }
  | { e: 'meteor'; x: number; z: number; lasts: number }
  | { e: 'well'; x: number; z: number; r: number; lasts: number }
  | { e: 'snap'; x: number; z: number }
  | { e: 'arc'; x1: number; z1: number; x2: number; z2: number }
  | { e: 'act'; id: number; act: 'wind' | 'hit' | 'slam' | 'swell' | 'call' }
  | { e: 'level'; id: number }
  | { e: 'drop'; x: number; z: number };

export type ShotKind = 'arrow' | 'orb' | 'falcon' | 'fireball' | 'bomb' | 'bullet' | 'boulder';
export type BlastKind =
  | 'orb' | 'fireball' | 'bomb' | 'bloater' | 'boss' | 'slam' | 'skyfall' | 'ring' | 'curse' | 'stones' | 'meteor' | 'well' | 'hammer';
export type CloudKind = 'poison' | 'smoke' | 'fire';

/** Messages only the receiver sees, and notices for everybody. */
export type Notice =
  | { n: 'leaving' }
  | { n: 'immortalLost' }
  | { n: 'killed'; amount: string }
  | { n: 'picked'; ref: LootRef; amount?: string }
  /** `times`: how often the skill has been upgraded now. */
  | { n: 'upgraded'; id: SkillId; times: number }
  | { n: 'refused'; why: RefuseReason }
  | { n: 'exitImmortal' }
  | { n: 'lastMinutes'; seconds: number };
export type RefuseReason = 'slotsFull' | 'ultimateTaken' | 'ultimateLevel' | 'mastered' | 'noTarget' | 'potionsFull' | 'fullHealth' | 'nothingHere';

export interface Snapshot {
  /** Server time in seconds since the match started. */
  t: number;
  /** Last input the server has applied. */
  ack: number;
  me: SelfView;
  /** How many players are in the room, in sight or not. */
  people: number;
  players: PlayerView[];
  monsters: MonsterView[];
  loot: LootView[];
  traps: TrapView[];
  /** The richest player, shown to everybody. */
  shown: { x: number; z: number; level: number; me: boolean } | null;
  /** The exits in sight: index and whether it is open, with the seconds until it changes. */
  exits: { i: number; open: boolean; left: number }[];
  events: GameEvent[];
  notices: Notice[];
}

export interface WaitingMessage {
  players: number;
  needed: number;
  /** Seconds until a bot joins, once that is announced. 0 while it is entering. Missing: no bot is on its way. */
  botIn?: number;
}

export type EndReason = 'killed' | 'fell' | 'extracted' | 'late' | 'cancelled' | 'incident' | 'disconnected';
export interface EndMessage {
  reason: EndReason;
  /** Stroops held at the end, and what is paid out after the fee. */
  held: string;
  paid: string;
  fee: string;
  room: string;
  character: string;
  level: number;
  seconds: number;
}

/** The chain has recorded how a character ended. */
export interface SettledMessage {
  tx: string;
}

/** Channels of the match connection. */
export const CHANNEL = {
  input: 'i',
  cast: 'c',
  pick: 'p',
  drink: 'd',
  cancel: 'x',
  waiting: 'w',
  snapshot: 's',
  end: 'e',
  settled: 't',
} as const;

// ---- web API

export interface PublicConfig {
  contractId: string;
  tokenId: string;
  stake: string;
  feeBps: number;
  rpcUrl: string;
  networkPassphrase: string;
  explorer: string;
  operator: string;
}

export interface SeatRequest {
  wallet: string;
  name: string;
  cls: ClassId;
  look: Look;
  /** Ticket of an earlier seat that was not paid for and is given up. */
  previous?: string;
}
export interface Seat {
  /** Room and character codes on the chain. */
  room: string;
  character: string;
  /** Id of the match room to connect to. */
  match: string;
  /** Secret of this seat, needed to enter. */
  ticket: string;
  /** The server's signature under this place, which the contract asks for, and when it runs out in seconds. */
  permit: string;
  until: number;
}

export type RecordKind = 'stake' | 'kill' | 'fall' | 'pick' | 'extract' | 'refund' | 'return' | 'reclaim';
export interface RoomRecord {
  kind: RecordKind;
  character: string;
  other: string | null;
  amount: string;
  fee: string;
  tx: string;
  at: number;
}
export interface RoomSummary {
  room: string;
  openedAt: number;
  closed: boolean;
  characters: number;
  staked: string;
}
export interface RoomHistory extends RoomSummary {
  /** Empty until the room is closed. */
  records: RoomRecord[];
}
/** What happened to the money of one fighter. */
export interface FighterHistory {
  room: string;
  characters: number;
  records: RoomRecord[];
}
