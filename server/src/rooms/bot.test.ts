import { CHANNEL, NAME_LENGTH, readLook, type WaitingMessage } from '@arena/shared';
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { hurt } from '../arena/damage.ts';
import type { Player } from '../arena/types.ts';
import { TestChain, TestPurse } from '../money/testchain.ts';
import { newBot } from './bot.ts';
import { STAKE, newWallet, openHouse, until } from './testkit.ts';

const purse = new TestPurse(new TestChain(), newWallet(), STAKE);
const { chain } = purse;
/** The tests change these times. The server reads them anew each time. */
const bots = { purse, after: 300, joins: 300 };
const { journal, keeper, game, Guest, sitDown, empty, extract } = await openHouse(chain, { bot: bots });
type Guest = InstanceType<typeof Guest>;
afterAll(() => game.stop());

/** Every test leaves the books in order: no room, no money in the contract, nothing owed. */
afterEach(async () => {
  Object.assign(purse, { lag: 0, failures: 0 });
  Object.assign(bots, { after: 300, joins: 300 });
  for (const room of game.lobby.rooms) await room.incident();
  await empty();
  await keeper.idle();
  expect([chain.vault(), journal.held()]).toEqual([0n, []]);
});

const pause = (ms: number) => new Promise((next) => setTimeout(next, ms));
/** Somebody who writes down everything heard while waiting. */
async function loner() {
  const since = Date.now();
  const g = await sitDown();
  const heard: WaitingMessage[] = [];
  g.room.onMessage(CHANNEL.waiting, (m: WaitingMessage) => heard.push(m));
  return Object.assign(g, { heard, since });
}
const announced = (g: Guest) => until('the bot to be announced', () => g.waiting?.botIn !== undefined);
const botIn = (g: Guest) => [...(g.host.arena?.players.values() ?? [])].find((p) => p.name.startsWith('Bot'))!;
/** A match with a bot. Everybody is immortal, so no monster gets in the way of a test. */
async function matchWithBot() {
  const g = await loner();
  await until('match to start', () => g.view);
  return { g, bot: botIn(g), before: purse.gain + STAKE };
}
const kill = (g: Guest, victim: Player, by: Player) => {
  victim.immortalUntil = 0;
  hurt(g.host.arena!, victim, 9999, { type: 'physical', by });
};
const leave = (g: Guest) => {
  g.player.immortalUntil = 0;
  extract(g);
};

describe('a bot for whoever waits alone', () => {
  it('is announced after the wait and not before, joins when the countdown is over, and pays like everybody', async () => {
    Object.assign(bots, { after: 600, joins: 500 });
    const { length } = purse.seats;
    const g = await loner();
    await until('waiting message', () => g.waiting);
    expect(g.waiting).toEqual({ players: 1, needed: 2 });
    await pause(300);
    expect([g.waiting, purse.seats.length]).toEqual([{ players: 1, needed: 2 }, length]);
    await announced(g);
    expect(g.waiting).toEqual({ players: 1, needed: 2, botIn: 1 });
    expect(Date.now() - g.since).toBeGreaterThanOrEqual(600);
    await pause(300);
    expect(g.host.arena).toBeNull();
    await until('match to start', () => g.view);
    expect(Date.now() - g.since).toBeGreaterThanOrEqual(1100);
    expect([g.view!.people, g.host.taken, purse.seats.length]).toEqual([2, 2, length + 1]);
    const { character } = purse.seats[length];
    expect(chain.characters.get(character)).toMatchObject({ owner: purse.wallet, balance: STAKE, status: 'Alive', room: g.seat.room });
    expect(journal.character(character)).toMatchObject({ status: 'alive', balance: STAKE });
    expect(botIn(g).code).toBe(character);
  });

  it('plays by itself', async () => {
    const { g, bot } = await matchWithBot();
    const { x, z } = bot;
    await until('the bot to walk', () => Math.hypot(bot.x - x, bot.z - z) > 3, 8000);
    expect(g.host.arena!.players.size).toBe(2);
  });

  it('does not come when two players are there', async () => {
    const { length } = purse.seats;
    const [a, b] = [await sitDown(), await sitDown()];
    await until('match to start', () => a.view && b.view);
    await pause(900);
    expect([purse.seats.length, a.host.taken]).toEqual([length, 2]);
  });

  it('stays away when a real player arrives in time, and gets its stake back', async () => {
    bots.joins = 900;
    const before = purse.gain;
    const a = await loner();
    await announced(a);
    await until('the stake of the bot', () => purse.gain === before - STAKE);
    const b = await sitDown();
    await until('match to start', () => a.view && b.view);
    expect(a.host.arena!.players.size).toBe(2);
    expect(botIn(a)).toBeUndefined();
    await until('refund', () => purse.gain === before);
    await pause(900);
    expect(a.host.taken).toBe(2);
  });

  it('gets a stake back that was still on its way when the real player arrived', async () => {
    bots.joins = 900;
    purse.lag = 500;
    const [before, { length }] = [purse.gain, purse.seats];
    const a = await loner();
    await announced(a);
    const b = await sitDown();
    await until('match to start', () => a.view && b.view);
    const { character } = purse.seats[length];
    expect(journal.character(character)!.status).toBe('reserved');
    await until('refund', () => journal.character(character)!.status === 'closed');
    expect(journal.fighter(character)!.records.map((r) => r.kind)).toEqual(['stake', 'refund']);
    expect([purse.gain, a.host.taken]).toEqual([before, 2]);
  });

  it('gets the stake back when the player cancels, before or after it has arrived', async () => {
    for (const lag of [0, 400]) {
      bots.joins = 2000;
      purse.lag = lag;
      const before = purse.gain;
      const { length } = purse.seats;
      const g = await loner();
      await announced(g);
      if (!lag) await until('the stake of the bot', () => purse.gain === before - STAKE);
      g.room.send(CHANNEL.cancel);
      await until('refund', () => g.tx);
      expect([g.end!.reason, g.paid]).toEqual(['cancelled', STAKE]);
      await until('refund of the bot', () => journal.character(purse.seats[length].character)?.status === 'closed');
      expect(purse.gain).toBe(before);
      await empty();
    }
  });

  it('leaves the player waiting when its stake fails, and tries again after the same wait', async () => {
    purse.failures = 1;
    purse.lag = 100;
    const g = await loner();
    await announced(g);
    await until('the bad news', () => g.waiting!.botIn === undefined);
    const failedAt = Date.now();
    expect([g.end, g.host.taken]).toEqual([null, 1]);
    await announced(g);
    expect(Date.now() - failedAt).toBeGreaterThan(250);
    await until('match to start', () => g.view);
    expect(g.heard.map((m) => m.botIn)).toEqual([undefined, 1, undefined, 1]);
  });

  it('says 0 while the stake takes longer than the countdown, and joins as soon as it is there', async () => {
    purse.lag = 900;
    const g = await loner();
    await until('the end of the countdown', () => g.waiting?.botIn === 0);
    expect(g.view).toBeNull();
    await until('match to start', () => g.view);
    expect(g.heard.map((m) => m.botIn)).toEqual([undefined, 1, 0]);
  });

  it('tells whoever comes back how long it still takes', async () => {
    bots.joins = 3000;
    const g = await loner();
    await announced(g);
    expect(g.waiting!.botIn).toBe(3);
    await g.room.leave(false);
    await pause(1300);
    g.waiting = null;
    await g.enter();
    await until('waiting message', () => g.waiting);
    expect(g.waiting).toEqual({ players: 1, needed: 2, botIn: 2 });
  });

  it('starts nothing while the player is away, and then at once', async () => {
    const g = await loner();
    await announced(g);
    await g.room.leave(false);
    await pause(700);
    expect(g.host.arena).toBeNull();
    await g.enter();
    await until('match to start', () => g.view);
    expect(botIn(g)).toBeDefined();
  });

  it('is not announced to somebody who is away', async () => {
    const { length } = purse.seats;
    const g = await loner();
    await g.room.leave(false);
    await pause(700);
    expect(purse.seats.length).toBe(length);
    await g.enter();
    await announced(g);
  });

  it('takes a place like any other while it lasts, and more players may join', async () => {
    const { g } = await matchWithBot();
    const late = await sitDown();
    await until('late player to see the match', () => late.view);
    expect([late.seat.room, late.view!.people]).toEqual([g.seat.room, 3]);
  });
});

describe('the money of a bot', () => {
  it('goes to whoever kills it, and no other bot comes into the running match', async () => {
    const { length } = purse.seats;
    const { g, bot, before } = await matchWithBot();
    kill(g, bot, g.player);
    await pause(1500);
    expect([g.player.money, g.host.taken, purse.seats.length]).toEqual([STAKE * 2n, 1, length + 1]);
    leave(g);
    await until('payout', () => g.tx);
    expect([g.paid, purse.gain]).toEqual([(STAKE * 19n) / 10n, before - STAKE]);
  });

  it('stays with it when it kills a player, and returns to its wallet as soon as it is alone', async () => {
    const { g, bot, before } = await matchWithBot();
    const { host } = g;
    kill(g, g.player, bot);
    await until('death message', () => g.end);
    expect(g.end).toMatchObject({ reason: 'killed', paid: '0' });
    await until('room to end', () => !host.open);
    await keeper.idle();
    expect([g.paid, purse.gain]).toEqual([0n, before + STAKE]);
    await until('room to close in the books', () => journal.history(g.seat.room)!.closed);
    const records = journal.history(g.seat.room)!.records.map((r) => [r.kind, r.amount, r.fee]);
    expect(records).toEqual([['stake', '100000000', '0'], ['stake', '100000000', '0'], ['kill', '100000000', '0'], ['refund', '200000000', '0']]);
  });

  it('returns in full when the last player leaves', async () => {
    const { g, before } = await matchWithBot();
    leave(g);
    await until('payout', () => g.tx);
    await empty();
    await keeper.idle();
    expect([g.paid, purse.gain]).toEqual([(STAKE * 19n) / 20n, before]);
  });

  it('returns when the server stops, in a match and on its way there', async () => {
    const { g, before } = await matchWithBot();
    await g.host.incident();
    await keeper.idle();
    expect([g.paid, purse.gain]).toEqual([STAKE, before]);
    await empty();
    purse.lag = 400;
    const next = await loner();
    await announced(next);
    // Waits for the stake that is on its way, or only the next start would find it.
    await next.host.incident();
    await keeper.idle();
    expect([next.paid, purse.gain, chain.vault()]).toEqual([STAKE, before, 0n]);
  });
});

describe('a new bot', () => {
  it('says what it is and looks like somebody a player could make', () => {
    for (let i = 0; i < 200; i++) {
      const { name, look } = newBot();
      expect(name).toMatch(/\bBot\b/);
      expect(name.length).toBeLessThanOrEqual(NAME_LENGTH);
      expect(readLook(look)).toEqual(look);
    }
  });
});
