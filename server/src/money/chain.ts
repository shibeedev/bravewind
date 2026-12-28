/** What the match server needs from the chain. The real one talks to Stellar, tests use an in-memory copy. */
export type ChainOp =
  | { op: 'start'; room: string }
  | { op: 'beat'; room: string }
  | { op: 'kill'; room: string; killer: string; victim: string }
  | { op: 'fall'; room: string; character: string }
  | { op: 'extract'; room: string; character: string }
  | { op: 'refund'; room: string; character: string }
  | { op: 'pick'; room: string; from: string; to: string };

export interface ChainCharacter {
  room: string;
  owner: string;
  balance: bigint;
  status: 'Alive' | 'Loose' | 'Closed';
}

export interface Chain {
  /** Applies a report in one transaction and returns its hash. Throws Rejected or Unreachable. */
  settle(ops: ChainOp[]): Promise<string>;
  character(code: string): Promise<ChainCharacter | null>;
  /** Hash of the transaction that staked, or paid back, a character. */
  findTx(kind: 'stake' | 'refund', room: string, character: string): Promise<string | null>;
}

/** The contract refused the report. Sending it again would not help. */
export class Rejected extends Error {}
/** The report was certainly not applied, for instance because the network was away. It can be sent again. */
export class Unreachable extends Error {}

export const FEE_BPS = 500n;
export const feeOf = (amount: bigint) => (amount * FEE_BPS) / 10_000n;
