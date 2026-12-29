import { Rejected, isOver, txOf, type Chain, type ChainOp } from './chain.ts';
import type { Journal } from './journal.ts';

/** Reports in one transaction at most. */
const BATCH = 16;
const RETRY_MS = 3000;
/** One node can be a ledger behind the others, so a refusal counts once it was given this often. */
const REFUSALS = 4;
/** After this many the payout is left to the next start of the server. The contract keeps the money until then. */
const PATIENCE = 40;
const wait = (ms: number) => new Promise((next) => setTimeout(next, ms));

interface Entry {
  op: ChainOp;
  done?: (tx: string) => void;
  /** How often the chain refused this payout, and when it was last tried. */
  refused: number;
  triedAt: number;
}

const paysOut = (op: ChainOp) => op.op === 'extract' || op.op === 'refund' || op.op === 'return';
const touches = (op: ChainOp): string[] =>
  op.op === 'kill' ? [op.killer, op.victim] : op.op === 'pick' ? [op.from, op.to] : 'character' in op ? [op.character] : [];

/**
 * Writes every money movement to the chain, strictly in the order it happened. The match never
 * waits for it. A payout is only sent once everything the character received before is confirmed.
 */
export class Keeper {
  private queue: Entry[] = [];
  private working: Promise<void> | null = null;
  private readonly chain: Chain;
  private readonly journal: Journal;
  private readonly pause: number;
  /** Called when the chain refuses a report of a room for good. */
  onBroken: (room: string, reason: string) => void = () => {};

  constructor(chain: Chain, journal: Journal, pause = RETRY_MS) {
    this.chain = chain;
    this.journal = journal;
    this.pause = pause;
  }

  add(op: ChainOp, done?: (tx: string) => void) {
    this.queue.push({ op, done, refused: 0, triedAt: 0 });
    this.working ??= this.work().finally(() => (this.working = null));
  }

  /**
   * The chain and the match disagree, so the chain counts. What is queued for the room is forgotten,
   * and everybody gets back what the chain has on record.
   */
  giveBackAll(room: string) {
    this.queue = this.queue.filter((e) => e.op.room !== room || e.op.op === 'refund');
    const queued = new Set(this.queue.flatMap((e) => (e.op.op === 'refund' ? [e.op.character] : [])));
    for (const c of this.journal.held(room)) if (!queued.has(c.code)) this.add({ op: 'refund', room, character: c.code });
  }

  /** Resolves once nothing is waiting any more, of one room or at all. */
  async idle(room?: string) {
    if (room !== undefined) while (this.queue.some((e) => e.op.room === room)) await wait(50);
    else while (this.working) await this.working;
  }

  /**
   * Whoever leaves takes part in nothing after that, so a payout that was refused can let the others
   * go first. But not forever: a busy server always has others.
   */
  private nextBatch(): Entry[] {
    const overdue = this.queue.find((e) => e.refused > 0 && Date.now() - e.triedAt > this.pause * 10);
    if (overdue) return [overdue];
    const batch: Entry[] = [];
    const seen = new Set<string>();
    const fresh = this.queue.filter((e) => e.refused === 0);
    if (fresh.length === 0) return this.queue.slice(0, 1);
    for (const e of fresh.slice(0, BATCH)) {
      if (paysOut(e.op) && touches(e.op).some((c) => seen.has(c))) break;
      for (const c of touches(e.op)) seen.add(c);
      batch.push(e);
    }
    return batch;
  }

  private async work() {
    // Lets everything that happens in the same moment travel together.
    await null;
    while (this.queue.length) {
      const batch = this.nextBatch();
      try {
        await this.send(batch);
      } catch (error) {
        if (!(error instanceof Rejected)) {
          await wait(this.pause);
          continue;
        }
        await this.oneByOne(batch);
      }
    }
  }

  private async send(batch: Entry[]) {
    const ops = batch.map((e) => e.op);
    const tx = await this.chain.settle(ops);
    // It is on the chain now. Sending it again would be refused, so only the note is tried again.
    for (;;) {
      try {
        this.journal.apply(ops, tx);
        break;
      } catch (error) {
        console.error('The journal cannot be written, trying again:', error);
        await wait(this.pause);
      }
    }
    this.queue = this.queue.filter((e) => !batch.includes(e));
    for (const e of batch) e.done?.(tx);
  }

  /** Finds the entry the contract refused, so the rest still goes through. */
  private async oneByOne(batch: Entry[]) {
    for (const e of batch) {
      for (let refused = 0; ; ) {
        if (!this.queue.includes(e)) break;
        try {
          await this.send([e]);
          break;
        } catch (error) {
          if (paysOut(e.op) && error instanceof Rejected) {
            await this.payoutRefused(e, error);
            break;
          }
          if (!(error instanceof Rejected) || ++refused < REFUSALS) {
            await wait(this.pause);
            continue;
          }
          this.drop(e);
          this.onBroken(e.op.room, error.message);
          break;
        }
      }
    }
  }

  private drop(e: Entry) {
    this.queue = this.queue.filter((q) => q !== e);
  }

  /**
   * A payout concerns one wallet, and its owner can make it fail on purpose. So it ends the match
   * only when the chain knows other balances than we do. Otherwise it is tried again behind the rest.
   */
  private async payoutRefused(e: Entry, error: Rejected) {
    if (this.queue.every((q) => q.refused > 0)) await wait(this.pause);
    e.triedAt = Date.now();
    if (++e.refused < REFUSALS) return;
    const { room, character: code } = e.op as { room: string; character: string };
    const [real, known] = [await this.chain.character(code).catch(() => null), this.journal.character(code)];
    if (!real || !known) return;
    if (isOver(real)) {
      // The player took the money back alone. That is no reason to end the match of the others.
      this.drop(e);
      this.journal.reclaimed(code, known.balance, await txOf(this.chain, 'refund', room, code));
    } else if (e.op.op === 'extract' && real.balance !== known.balance) {
      this.drop(e);
      this.onBroken(room, error.message);
    } else if (e.refused >= PATIENCE) {
      this.drop(e);
      console.error(`Stellar keeps refusing to pay character ${code}. The next start of the server tries again.`);
    }
  }
}
