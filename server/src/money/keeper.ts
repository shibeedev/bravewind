import { Rejected, type Chain, type ChainOp } from './chain.ts';
import type { Journal } from './journal.ts';

/** Reports in one transaction at most. */
const BATCH = 16;
const RETRY_MS = 3000;

interface Entry {
  op: ChainOp;
  done?: (tx: string) => void;
}

const paysOut = (op: ChainOp) => op.op === 'extract' || op.op === 'refund';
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
  /** Called when the chain refuses a report of a room for good. */
  onBroken: (room: string, reason: string) => void = () => {};

  constructor(chain: Chain, journal: Journal) {
    this.chain = chain;
    this.journal = journal;
  }

  add(op: ChainOp, done?: (tx: string) => void) {
    this.queue.push({ op, done });
    this.working ??= this.work().finally(() => (this.working = null));
  }

  /** Forgets what is still queued for a room, after the chain and the match disagree. */
  drop(room: string) {
    this.queue = this.queue.filter((e) => e.op.room !== room);
  }

  /** Resolves once nothing is waiting any more. */
  async idle() {
    while (this.working) await this.working;
  }

  private nextBatch(): Entry[] {
    const batch: Entry[] = [];
    const seen = new Set<string>();
    for (const e of this.queue.slice(0, BATCH)) {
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
          await new Promise((next) => setTimeout(next, RETRY_MS));
          continue;
        }
        await this.oneByOne(batch);
      }
    }
  }

  private async send(batch: Entry[]) {
    const tx = await this.chain.settle(batch.map((e) => e.op));
    this.journal.apply(batch.map((e) => e.op), tx);
    this.queue = this.queue.filter((e) => !batch.includes(e));
    for (const e of batch) e.done?.(tx);
  }

  /** Finds the entry the contract refused, so the rest still goes through. */
  private async oneByOne(batch: Entry[]) {
    for (const e of batch) {
      for (;;) {
        if (!this.queue.includes(e)) break;
        try {
          await this.send([e]);
          break;
        } catch (error) {
          if (!(error instanceof Rejected)) {
            await new Promise((next) => setTimeout(next, RETRY_MS));
            continue;
          }
          this.queue = this.queue.filter((q) => q !== e);
          this.onBroken(e.op.room, error.message);
          break;
        }
      }
    }
  }
}
