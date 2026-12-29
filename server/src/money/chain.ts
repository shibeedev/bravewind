/** What the match server needs from the chain. The real one talks to Stellar, tests use an in-memory copy. */
export type ChainOp =
  | { op: 'start'; room: string }
  | { op: 'beat'; room: string }
  | { op: 'kill'; room: string; killer: string; victim: string }
  | { op: 'fall'; room: string; character: string }
  | { op: 'extract'; room: string; character: string }
  | { op: 'refund'; room: string; character: string }
  /** Loose money nobody took, when the room closes. Costs the fee, unlike a refund. */
  | { op: 'return'; room: string; character: string }
  | { op: 'pick'; room: string; from: string; to: string };

export interface ChainCharacter {
  room: string;
  owner: string;
  balance: bigint;
  /** Owed: gone, but its wallet refused the money, which waits in the contract for that wallet. */
  status: 'Alive' | 'Loose' | 'Closed' | 'Owed';
}

/** Whether the match has nothing left to do for a character. */
export const isOver = (c: ChainCharacter) => c.status === 'Closed' || c.status === 'Owed';

/** One thing the contract has on record, with the transaction that did it. */
export interface ChainEvent {
  op: Exclude<ChainOp, { op: 'start' } | { op: 'beat' }> | { op: 'stake'; room: string; character: string };
  tx: string;
}

export interface Chain {
  /** Signs a place in a room. The contract takes no stake without it. `until` is in seconds. */
  permit(wallet: string, room: string, character: string, until: number): string;
  /** Applies a report in one transaction and returns its hash. Throws Rejected or Unreachable. */
  settle(ops: ChainOp[]): Promise<string>;
  character(code: string): Promise<ChainCharacter | null>;
  /** Characters the contract counts as alive in a room. */
  alive(room: string): Promise<number>;
  /** What happened to the money of a room during the last hours, oldest first. */
  events(room: string): Promise<ChainEvent[]>;
}

/** Hash of the transaction that staked, or paid back, a character. Empty when it is too long ago. */
export async function txOf(chain: Chain, kind: 'stake' | 'refund', room: string, character: string): Promise<string> {
  const events = await chain.events(room).catch(() => []);
  return events.find(({ op }) => op.op === kind && op.character === character)?.tx ?? '';
}

/** The contract refused the report. Sending it again would not help. */
export class Rejected extends Error {}
/** The report was certainly not applied, for instance because the network was away. It can be sent again. */
export class Unreachable extends Error {}

export const FEE_BPS = 500n;
export const feeOf = (amount: bigint) => (amount * FEE_BPS) / 10_000n;
