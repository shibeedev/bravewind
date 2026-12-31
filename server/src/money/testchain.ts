import type { Seat } from '@arena/shared';
import { Rejected, Unreachable, feeOf, isOver, type Chain, type ChainCharacter, type ChainEvent, type ChainOp } from './chain.ts';
import type { Purse } from './purse.ts';

/** The contract's rules in memory, for tests. It refuses exactly what the real one refuses. */
export class TestChain implements Chain {
  readonly characters = new Map<string, ChainCharacter>();
  readonly started = new Set<string>();
  readonly wallets = new Map<string, bigint>();
  readonly reports: ChainOp[][] = [];
  fees = 0n;
  /** The next calls to fail as if the network was away. */
  outages = 0;
  /** The next calls to refuse, as a node does that has not seen the latest ledger. */
  behind = 0;
  /** Wallets that take no money. */
  readonly blocked = new Set<string>();
  /** How many more times the payout of a character makes its whole report fail. */
  readonly jammed = new Map<string, number>();
  /** Makes every look at a character take this long, in milliseconds. */
  lag = 0;
  private readonly log: ChainEvent[] = [];
  private txs = 0;

  stake(owner: string, room: string, code: string, amount: bigint) {
    this.characters.set(code, { room, owner, balance: amount, status: 'Alive' });
    this.wallets.set(owner, (this.wallets.get(owner) ?? 0n) - amount);
    this.log.push({ op: { op: 'stake', room, character: code }, tx: `stake-${code}` });
  }

  permit() {
    return '';
  }

  vault() {
    return [...this.characters.values()].reduce((sum, c) => sum + c.balance, 0n);
  }

  async settle(ops: ChainOp[]) {
    await new Promise((next) => setTimeout(next, 5));
    if (this.outages > 0) {
      this.outages--;
      throw new Unreachable('away');
    }
    if (this.behind > 0) {
      this.behind--;
      throw new Rejected('nobody by that code');
    }
    for (const op of ops) {
      const left = op.op === 'extract' || op.op === 'refund' || op.op === 'return' ? (this.jammed.get(op.character) ?? 0) : 0;
      if (left > 0 && 'character' in op) {
        this.jammed.set(op.character, left - 1);
        throw new Rejected('the wallet changed in the last moment');
      }
    }
    const before = structuredClone({ characters: [...this.characters], wallets: [...this.wallets], fees: this.fees });
    try {
      for (const op of ops) this.apply(op);
    } catch (error) {
      this.characters.clear();
      for (const [code, c] of before.characters) this.characters.set(code, c);
      for (const [owner, held] of before.wallets) this.wallets.set(owner, held);
      this.fees = before.fees;
      throw error;
    }
    this.reports.push(ops);
    const tx = `tx${++this.txs}`;
    for (const op of ops) if (op.op !== 'start' && op.op !== 'beat') this.log.push({ op, tx });
    return tx;
  }

  private need(code: string, status: ChainCharacter['status']) {
    const c = this.characters.get(code);
    if (c?.status !== status) throw new Rejected(`${code} is not ${status}`);
    return c;
  }

  private apply(op: ChainOp) {
    if (op.op === 'start') return void this.started.add(op.room);
    if (op.op === 'beat') return;
    if (op.op !== 'refund' && !this.started.has(op.room)) throw new Rejected('not started');
    if (op.op === 'kill' || op.op === 'pick') {
      const [from, to] = op.op === 'kill' ? [this.need(op.victim, 'Alive'), this.need(op.killer, 'Alive')] : [this.need(op.from, 'Loose'), this.need(op.to, 'Alive')];
      if (from === to || from.room !== to.room) throw new Rejected('wrong pair');
      to.balance += from.balance;
      Object.assign(from, { balance: 0n, status: 'Closed' });
    } else if (op.op === 'fall') this.need(op.character, 'Alive').status = 'Loose';
    else {
      const c = this.characters.get(op.character);
      if (!c || isOver(c) || (op.op === 'extract' && c.status !== 'Alive') || (op.op === 'return' && c.status !== 'Loose')) throw new Rejected('nothing held');
      const fee = op.op === 'refund' ? 0n : feeOf(c.balance);
      this.fees += fee;
      if (this.blocked.has(c.owner)) return void Object.assign(c, { balance: c.balance - fee, status: 'Owed' });
      this.wallets.set(c.owner, (this.wallets.get(c.owner) ?? 0n) + c.balance - fee);
      Object.assign(c, { balance: 0n, status: 'Closed' });
    }
  }

  async character(code: string) {
    if (this.lag) await new Promise((next) => setTimeout(next, this.lag));
    return structuredClone(this.characters.get(code) ?? null);
  }

  async alive(room: string) {
    return [...this.characters.values()].filter((c) => c.room === room && c.status === 'Alive').length;
  }

  async events(room: string) {
    return this.log.filter((e) => e.op.room === room);
  }
}

export class TestPurse implements Purse {
  readonly wallet: string;
  /** Milliseconds until a stake is on the chain. */
  lag = 0;
  /** The next stakes to fail. */
  failures = 0;
  readonly seats: Seat[] = [];
  readonly chain: TestChain;
  private readonly amount: bigint;

  constructor(chain: TestChain, wallet: string, amount: bigint) {
    this.chain = chain;
    this.wallet = wallet;
    this.amount = amount;
  }

  async stake(seat: Seat) {
    this.seats.push(seat);
    await new Promise((next) => setTimeout(next, this.lag));
    if (this.failures > 0) {
      this.failures--;
      throw new Unreachable('away');
    }
    this.chain.stake(this.wallet, seat.room, seat.character, this.amount);
  }

  /** What it has won or lost. */
  get gain() {
    return this.chain.wallets.get(this.wallet) ?? 0n;
  }
}
