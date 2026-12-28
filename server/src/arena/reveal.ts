import type { Arena } from './arena.ts';
import type { Player } from './types.ts';

/** The player everybody sees on the map: the richest one, the earlier one on a tie, nobody while all are equal. */
export function richest(arena: Arena): Player | null {
  const players = [...arena.players.values()];
  if (players.length < 2 || players.every((p) => p.money === players[0].money)) return null;
  return players.reduce((a, b) => (b.money > a.money || (b.money === a.money && b.moneySince < a.moneySince) ? b : a));
}
