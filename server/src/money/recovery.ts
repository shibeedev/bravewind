import { STAKE } from '../config.ts';
import { txOf, type Chain } from './chain.ts';
import type { Journal } from './journal.ts';
import type { Keeper } from './keeper.ts';

/** A signed stake can reach the chain for about an hour. After this, an unpaid seat is forgotten. */
const FORGET_MS = 90 * 60_000;

/** Adds what the chain did in the moment of a crash, when the answer never reached the journal. */
async function catchUp(chain: Chain, journal: Journal, room: string) {
  const events = await chain.events(room);
  for (const tx of new Set(events.map((e) => e.tx))) {
    if (journal.hasTx(tx)) continue;
    const ops = events.filter((e) => e.tx === tx).map((e) => e.op);
    for (const op of ops) if (op.op === 'stake') journal.staked(op.character, STAKE, tx);
    journal.apply(ops.filter((op) => op.op !== 'stake'), tx);
  }
}

/**
 * Runs before the server takes players. Whoever still holds money from a match that a crash or a
 * restart cut short gets it back, without a fee.
 */
export async function giveBackOldMoney(chain: Chain, journal: Journal, keeper: Keeper, log: (line: string) => void) {
  const rooms = new Set(journal.held().map((c) => c.room));
  for (const room of rooms) await catchUp(chain, journal, room);
  for (const c of journal.held()) {
    const real = await chain.character(c.code);
    if (!real) continue;
    if (real.status === 'Closed') journal.reclaimed(c.code, c.balance, await txOf(chain, 'refund', c.room, c.code));
    else keeper.add({ op: 'refund', room: c.room, character: c.code }, (tx) => log(`Refunded character ${c.code}: ${tx}`));
  }
  for (const room of rooms) journal.closeRoom(room);
}

/**
 * Looks for stakes of seats that were given up: a player may have signed and then closed the page.
 * `promised` tells which seats a room still keeps.
 */
export async function giveBackLateStakes(chain: Chain, journal: Journal, keeper: Keeper, promised: (code: string) => boolean) {
  for (const c of journal.reserved()) {
    if (promised(c.code)) continue;
    const real = await chain.character(c.code);
    if (journal.character(c.code)?.status !== 'reserved') continue;
    if (real) {
      journal.staked(c.code, STAKE, await txOf(chain, 'stake', c.room, c.code));
      if (real.status === 'Closed') journal.reclaimed(c.code, STAKE, await txOf(chain, 'refund', c.room, c.code));
      else keeper.add({ op: 'refund', room: c.room, character: c.code });
    } else if (Date.now() - c.reserved_at > FORGET_MS) journal.forget(c.code);
  }
}
