import { STAKE } from '../config.ts';
import type { Chain } from './chain.ts';
import type { Journal } from './journal.ts';
import type { Keeper } from './keeper.ts';

/**
 * Runs before the server takes players. Whoever still holds money from a match that a crash or a
 * restart cut short gets it back, without a fee.
 */
export async function giveBackOldMoney(chain: Chain, journal: Journal, keeper: Keeper, log: (line: string) => void) {
  const rooms = new Set<string>();
  for (const c of journal.open()) {
    rooms.add(c.room);
    const real = await chain.character(c.code);
    if (!real) {
      journal.forget(c.code);
      continue;
    }
    if (c.status === 'reserved') journal.staked(c.code, STAKE, (await chain.findTx('stake', c.room, c.code)) ?? '');
    if (real.status === 'Closed') journal.reclaimed(c.code, c.balance, (await chain.findTx('refund', c.room, c.code)) ?? '');
    else keeper.add({ op: 'refund', room: c.room, character: c.code }, (tx) => log(`Refunded character ${c.code}: ${tx}`));
  }
  for (const room of rooms) journal.closeRoom(room);
}
