import { mkdtempSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Client, type Room } from '@colyseus/sdk';
import { Keypair, StrKey } from '@stellar/stellar-sdk';
import { CHANNEL, GATES, PLAIN_LOOK, RULES, type EndMessage, type FighterHistory, type PublicConfig, type RoomHistory, type Seat, type Snapshot, type WaitingMessage } from '@arena/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { hurt } from '../arena/damage.ts';
import { startGame, type Game } from '../game.ts';
import { TestChain } from '../money/testchain.ts';
import { Journal } from '../money/journal.ts';
import { Keeper } from '../money/keeper.ts';
import { giveBackLateStakes, giveBackOldMoney } from '../money/recovery.ts';
import type { ArenaRoom } from './room.ts';

const STAKE = 100_000_000n;
const chain = new TestChain();
const journal = new Journal(':memory:');
const keeper = new Keeper(chain, journal, 50);
let game: Game;
let url = '';

beforeAll(async () => {
  const probe = createServer().listen(0);
  const { port } = probe.address() as AddressInfo;
  await new Promise((done) => probe.close(done));
  url = `http://127.0.0.1:${port}`;
  game = await startGame({
    http: createServer(), port, chain, journal, keeper, stake: STAKE, relay: async () => ({ hash: 'x' }), config: {} as PublicConfig, perMinute: 1000, unpaid: 12,
  });
});
afterAll(() => game.stop());

const newWallet = () => StrKey.encodeContract(Keypair.random().rawPublicKey());
const until = async (what: string, ok: () => unknown, ms = 4000) => {
  for (let i = 0; i < ms / 10; i++) {
    if (await ok()) return;
    await new Promise((next) => setTimeout(next, 10));
  }
  throw new Error(`timed out waiting for: ${what}`);
};
const post = async <T>(path: string, body: unknown) => (await fetch(`${url}/api/${path}`, {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
})).json() as T;

class Guest {
  seat!: Seat;
  room!: Room;
  waiting: WaitingMessage | null = null;
  view: Snapshot | null = null;
  end: EndMessage | null = null;
  tx = '';
  readonly wallet: string;
  constructor(wallet = newWallet()) {
    this.wallet = wallet;
  }

  async reserve(previous?: string) {
    this.seat = await post<Seat>('seats', { wallet: this.wallet, cls: 'warrior', name: 'Rowan', look: PLAIN_LOOK, previous });
    return this;
  }
  stake(amount = STAKE) {
    chain.stake(this.wallet, this.seat.room, this.seat.character, amount);
    return this;
  }
  async enter() {
    this.room = await new Client(url).joinById(this.seat.match, { ticket: this.seat.ticket });
    this.room.reconnection.enabled = false;
    this.room.onMessage(CHANNEL.waiting, (m: WaitingMessage) => (this.waiting = m));
    this.room.onMessage(CHANNEL.snapshot, (m: Snapshot) => (this.view = m));
    this.room.onMessage(CHANNEL.end, (m: EndMessage) => (this.end = m));
    this.room.onMessage(CHANNEL.settled, (m: { tx: string }) => (this.tx = m.tx));
    return this;
  }
  /** The server's side of this guest. */
  get host(): ArenaRoom {
    return [...game.lobby.rooms].find((r) => r.code === this.seat.room)!;
  }
  get player() {
    return [...this.host.arena!.players.values()].find((p) => p.code === this.seat.character)!;
  }
  get paid() {
    return chain.wallets.get(this.wallet)! + STAKE;
  }
}
const sitDown = async () => (await new Guest().reserve()).stake().enter();
/** A started match with `n` players who can be hurt. */
async function match(n: number) {
  const guests: Guest[] = [];
  for (let i = 0; i < n; i++) guests.push(await sitDown());
  await until('match to start', () => guests.every((g) => g.view));
  for (const g of guests) g.player.immortalUntil = 0;
  return guests;
}
const empty = () => until('rooms to close', () => game.lobby.rooms.size === 0);
/** Leaves through the open exit at once. */
const extract = (g: Guest) => {
  const gate = GATES[g.host.arena!.exit.open];
  Object.assign(g.player, { x: gate.x, z: gate.z, stood: { x: gate.x, z: gate.z }, leaving: 9.99, noticeAt: Infinity });
};

describe('waiting', () => {
  it('waits alone, starts with the second player, and returns the whole stake on cancel', async () => {
    const a = await sitDown();
    await until('waiting message', () => a.waiting);
    expect([a.waiting, a.view]).toEqual([{ players: 1, needed: 2 }, null]);
    a.room.send(CHANNEL.cancel);
    await until('refund', () => a.tx);
    expect(a.end).toMatchObject({ reason: 'cancelled', paid: STAKE.toString(), fee: '0' });
    expect(chain.wallets.get(a.wallet)).toBe(0n);
    await empty();
  });

  it('never lets anyone in without a confirmed, complete stake of the same wallet', async () => {
    const g = await new Guest().reserve();
    await expect(g.enter()).rejects.toThrow(/not confirmed/);
    g.stake(STAKE - 1n);
    await expect(g.enter()).rejects.toThrow(/not confirmed/);
    chain.stake(newWallet(), g.seat.room, g.seat.character, STAKE);
    await expect(g.enter()).rejects.toThrow(/not confirmed/);
    g.stake();
    g.seat.ticket = 'guessed';
    await expect(g.enter()).rejects.toThrow(/no longer available/);
    await g.host.incident();
    await empty();
    await keeper.idle();
    expect(chain.vault()).toBe(0n);
  });

  it('refuses nonsense requests for a seat', async () => {
    const fine = { wallet: newWallet(), cls: 'mage', name: 'Mira', look: PLAIN_LOOK };
    const wrong = [
      { wallet: 'me' }, { cls: 'bard' }, { name: '' }, { name: ' \n\u200b ' }, { name: 7 }, { look: 'male' }, { look: null }, { look: { ...PLAIN_LOOK, gender: 'orc' } },
      { look: { ...PLAIN_LOOK, hair: 4 } }, { look: { ...PLAIN_LOOK, gender: 'female', hair: 3 } }, { look: { ...PLAIN_LOOK, skin: -1 } }, { look: { ...PLAIN_LOOK, outfit: 0.5 } },
      { look: { ...PLAIN_LOOK, eyes: '1' } },
    ];
    for (const body of [{}, ...wrong.map((part) => ({ ...fine, ...part }))]) expect(await post('seats', body)).toHaveProperty('error', expect.stringMatching(/A seat needs/));
  });
});

describe('somebody who waits', () => {
  it('gets the next player, although a running match has free places too', async () => {
    const [a, b] = await match(2);
    // Everybody finds the first room full for a moment.
    a.host.open = false;
    const alone = await sitDown();
    b.host.open = true;
    await until('waiting message', () => alone.waiting);
    const next = await sitDown();
    await until('match to start', () => alone.view && next.view);
    expect(next.seat.room).toBe(alone.seat.room);
    await Promise.all([a, alone].map((g) => g.host.incident()));
    await empty();
  });
});

describe('names and looks', () => {
  it('reach the others tidied up, and nothing else that was sent along', async () => {
    const look = { ...PLAIN_LOOK, gender: 'female', hair: 2, skin: 4, outfit: 3 } as const;
    const [a, b] = [await sitDown(), new Guest()];
    b.seat = await post<Seat>('seats', { wallet: b.wallet, cls: 'mage', name: '  Mira\n of  the long name ', look: { ...look, crown: true } });
    await b.stake().enter();
    await until('match to start', () => a.view && b.view);
    Object.assign(b.player, { x: a.player.x + 2, z: a.player.z, shownUntil: Infinity });
    await until('the other in sight', () => a.view!.players.length);
    expect(a.view!.players[0]).toMatchObject({ name: 'Mira of the long', look });
    expect(a.view!.players[0].look).not.toHaveProperty('crown');
    expect(a.view!.people).toBe(2);
    await a.host.incident();
    await empty();
  });
});

describe('rooms', () => {
  it('fills a room to ten, then opens another', async () => {
    const guests = await match(2);
    for (let i = 2; i < 10; i++) guests.push(await new Guest().reserve());
    const rooms = guests.map((g) => g.seat.room);
    expect(new Set(rooms).size).toBe(1);
    const eleventh = await new Guest().reserve();
    expect(eleventh.seat.room).not.toBe(rooms[0]);
    for (const room of [...game.lobby.rooms]) await room.incident();
    await empty();
    await keeper.idle();
    expect(chain.vault()).toBe(0n);
  });

  it('gives a wallet one fighter at a time, waiting or fighting, and another one once that is over', async () => {
    const refused = { error: expect.stringMatching(/already has a fighter in another window/) };
    const a = await sitDown();
    expect((await new Guest(a.wallet).reserve()).seat).toEqual(refused);
    const b = await sitDown();
    await until('match to start', () => a.view && b.view);
    expect((await new Guest(a.wallet).reserve()).seat).toEqual(refused);
    a.player.immortalUntil = 0;
    extract(a);
    await until('exit', () => a.end);
    const again = await new Guest(a.wallet).reserve();
    expect(again.seat.room).toBe(b.seat.room);
    await b.host.incident();
    await empty();
    await keeper.idle();
    expect(chain.vault()).toBe(0n);
  });

  it('takes more players while running, and closes when the last one is gone', async () => {
    const [a, b] = await match(2);
    const late = await sitDown();
    await until('late player to see the match', () => late.view);
    expect(late.seat.room).toBe(a.seat.room);
    expect(late.view!.me.immortalFor).toBeGreaterThan(179);
    hurt(a.host.arena!, b.player, 999, { type: 'physical', by: a.player });
    extract(a);
    await until('exit', () => a.end);
    expect(late.host.open).toBe(true);
    late.player.immortalUntil = 0;
    extract(late);
    await empty();
    await keeper.idle();
    expect(chain.vault()).toBe(0n);
  });
});

describe('money of a match', () => {
  it('moves on a kill, pays 95% on the way out, and the books agree', async () => {
    const fees = chain.fees;
    const [a, b, c] = await match(3);
    const { room } = a.seat;
    const reports = chain.reports.length;
    hurt(a.host.arena!, b.player, 999, { type: 'physical', by: a.player });
    hurt(a.host.arena!, c.player, 999, { type: 'physical', by: a.player });
    await until('death message', () => b.end && c.end);
    expect(b.end).toMatchObject({ reason: 'killed', paid: '0', held: STAKE.toString() });
    extract(a);
    await until('payout', () => a.tx);
    expect(a.end).toMatchObject({ reason: 'extracted', held: '300000000', paid: '285000000', fee: '15000000' });
    expect([a.paid, b.paid, c.paid]).toEqual([285_000_000n, 0n, 0n]);
    expect(chain.fees - fees).toBe(15_000_000n);
    // The payout never travels together with money the player just received.
    const sent = chain.reports.slice(reports).map((ops) => ops.map((o) => o.op));
    for (const ops of sent) expect(ops.includes('kill') && ops.includes('extract')).toBe(false);
    await empty();
    await until('room to close in the books', () => journal.history(room)!.closed);
    const history = (await (await fetch(`${url}/api/rooms/${room}`)).json()) as RoomHistory;
    expect(history.records.map((r) => r.kind)).toEqual(['stake', 'stake', 'stake', 'kill', 'kill', 'extract']);
    expect(history.records.every((r) => r.tx)).toBe(true);
    expect(JSON.stringify(history)).not.toContain(a.wallet);
  });

  it('returns loose money to whoever dropped it when the room closes, for the same fee as the exit', async () => {
    const [a, b] = await match(2);
    hurt(a.host.arena!, b.player, 999, { type: 'physical', by: null });
    await until('fall', () => b.end);
    expect(b.end!.reason).toBe('fell');
    extract(a);
    await empty();
    await keeper.idle();
    expect([a.paid, b.paid]).toEqual([95_000_000n, 95_000_000n]);
    expect(chain.vault()).toBe(0n);
  });

  it('survives an outage of the network without losing or doubling anything', async () => {
    const [a, b] = await match(2);
    await keeper.idle();
    chain.outages = 1;
    hurt(a.host.arena!, b.player, 999, { type: 'physical', by: a.player });
    extract(a);
    await until('payout after the outage', () => a.tx);
    expect([a.paid, b.paid]).toEqual([190_000_000n, 0n]);
    await empty();
  });

  it('gives everybody the recorded money back when the chain refuses a report', async () => {
    const [a, b, c] = await match(3);
    await keeper.idle();
    // The chain already closed b: the match and the chain disagree from here on.
    Object.assign(chain.characters.get(b.seat.character)!, { status: 'Closed', balance: 0n });
    hurt(a.host.arena!, b.player, 999, { type: 'physical', by: a.player });
    await until('incident', () => a.end && c.end);
    expect([a.end!.reason, c.end!.reason]).toEqual(['incident', 'incident']);
    await keeper.idle();
    expect([a.paid, c.paid]).toEqual([STAKE, STAKE]);
    await empty();
  });
});

describe('ninety minutes', () => {
  /** Lets a guest's stake be this many seconds ago. */
  const staked = (g: Guest, ago: number) => {
    const { guests } = g.host as unknown as { guests: Map<string, { paidAt: number }> };
    guests.get(g.seat.ticket)!.paidAt = Date.now() - ago * 1000;
  };

  it('ends a stay like an exit does, after a warning, and the others play on', async () => {
    const [a, b, c] = await match(3);
    hurt(a.host.arena!, b.player, 999, { type: 'physical', by: a.player });
    const heard: string[] = [];
    a.room.onMessage(CHANNEL.snapshot, (m: Snapshot) => heard.push(...m.notices.map((n) => n.n)));
    staked(a, RULES.staySeconds - RULES.stayWarnSeconds + 1);
    await until('the warning', () => heard.includes('lastMinutes'));
    await new Promise((next) => setTimeout(next, 1200));
    expect([heard.filter((n) => n === 'lastMinutes').length, a.end]).toEqual([1, null]);
    staked(a, RULES.staySeconds + 1);
    await until('payment', () => a.tx);
    expect(a.end).toMatchObject({ reason: 'late', held: (STAKE * 2n).toString(), paid: ((STAKE * 19n) / 10n).toString(), fee: (STAKE / 10n).toString() });
    expect(a.paid).toBe((STAKE * 19n) / 10n);
    expect(c.player.money).toBe(STAKE);
    await c.host.incident();
    await empty();
  });

  it('warns whoever was away in that moment as soon as they are back', async () => {
    const [a, b] = await match(2);
    await a.room.leave();
    await until('the lost connection', () => !a.player.connected);
    staked(a, RULES.staySeconds - 100);
    await new Promise((next) => setTimeout(next, 1200));
    const heard: number[] = [];
    await a.enter();
    a.room.onMessage(CHANNEL.snapshot, (m: Snapshot) => heard.push(...m.notices.flatMap((n) => (n.n === 'lastMinutes' ? [n.seconds] : []))));
    await until('the warning', () => heard.length);
    expect(heard[0]).toBeGreaterThan(90);
    expect(heard[0]).toBeLessThan(100);
    await b.host.incident();
    await empty();
  });

  it('gives the whole stake back to whoever waited that long for a rival', async () => {
    const a = await sitDown();
    await until('waiting', () => a.waiting);
    staked(a, RULES.waitSeconds - 60);
    await new Promise((next) => setTimeout(next, 200));
    expect(a.end).toBeNull();
    staked(a, RULES.waitSeconds + 1);
    await until('refund', () => a.tx);
    expect(a.end).toMatchObject({ reason: 'cancelled', fee: '0' });
    expect(a.paid).toBe(STAKE);
    await empty();
  });

  it('returns a purse nobody took, although the room goes on', async () => {
    const [a, b] = await match(2);
    a.host.arena!.fall(a.player, 'fell');
    // It lies there for anybody until its time is up.
    await new Promise((next) => setTimeout(next, 1200));
    await keeper.idle();
    expect(a.paid).toBe(0n);
    staked(a, RULES.staySeconds + 1);
    await until('the purse to come back', () => a.paid > 0n);
    expect(a.paid).toBe((STAKE * 19n) / 20n);
    expect([...b.host.arena!.loot.values()].filter((l) => l.ref.kind === 'money')).toEqual([]);
    await b.host.incident();
    await empty();
    await keeper.idle();
    expect(chain.vault()).toBe(0n);
  });
});

describe('when the chain refuses a report', () => {
  it('asks again before it believes it, because a node can be a ledger behind', async () => {
    const [a, b] = await match(2);
    await keeper.idle();
    chain.behind = 3;
    hurt(a.host.arena!, b.player, 999, { type: 'physical', by: a.player });
    extract(a);
    await until('payout', () => a.tx);
    expect([a.end!.reason, a.paid]).toEqual(['extracted', 190_000_000n]);
    await empty();
  });

  it('still pays whoever left just before, with what the chain has on record', async () => {
    const [a, b, c] = await match(3);
    await keeper.idle();
    Object.assign(chain.characters.get(b.seat.character)!, { status: 'Closed', balance: 0n });
    hurt(a.host.arena!, b.player, 999, { type: 'physical', by: a.player });
    extract(c);
    await until('the end of the match', () => a.end && c.end);
    await keeper.idle();
    expect([a.paid, c.paid]).toEqual([STAKE, STAKE]);
    expect(a.end!.paid).toBe(STAKE.toString());
    await empty();
  });

  it('lets the others play on when somebody who left took the money back alone', async () => {
    const [a, b, c] = await match(3);
    await keeper.idle();
    chain.wallets.set(b.wallet, chain.wallets.get(b.wallet)! + STAKE);
    Object.assign(chain.characters.get(b.seat.character)!, { status: 'Closed', balance: 0n });
    extract(b);
    await until('the books to agree', () => journal.character(b.seat.character)!.status === 'closed');
    await keeper.idle();
    expect([a.end, c.end, b.paid]).toEqual([null, null, STAKE]);
    await a.host.incident();
    await until('room to close in the books', () => journal.history(a.seat.room)!.closed);
    expect(journal.history(a.seat.room)!.records.filter((r) => r.kind === 'reclaim').map((r) => r.character)).toEqual([b.seat.character]);
  });

  it('tries a refused payout again although there is always something else to report', async () => {
    const [a, b, c] = await match(3);
    await keeper.idle();
    chain.jammed.set(b.seat.character, 2);
    const busy = setInterval(() => keeper.add({ op: 'beat', room: a.seat.room }), 3);
    extract(b);
    await until('payout', () => b.tx);
    clearInterval(busy);
    expect(b.paid).toBe((STAKE * 19n) / 20n);
    await c.host.incident();
    await empty();
  });

  it('pays everybody else when one refund is refused', async () => {
    const [a, b, c] = await match(3);
    await keeper.idle();
    // b took the money back alone, after an outage.
    chain.wallets.set(b.wallet, chain.wallets.get(b.wallet)! + STAKE);
    Object.assign(chain.characters.get(b.seat.character)!, { status: 'Closed', balance: 0n });
    await a.host.incident();
    await keeper.idle();
    expect([a.paid, b.paid, c.paid]).toEqual([STAKE, STAKE, STAKE]);
    expect(journal.held(a.seat.room)).toEqual([]);
    await empty();
  });
});

describe('a wallet that does not take its money', () => {
  it('leaves it in the contract, and the match goes on for everybody else', async () => {
    const [a, b, c] = await match(3);
    chain.blocked.add(a.wallet);
    extract(a);
    await until('the payout to be recorded', () => a.tx);
    expect(chain.characters.get(a.seat.character)).toMatchObject({ status: 'Owed', balance: 95_000_000n });
    expect([b.end, c.end, b.host.open]).toEqual([null, null, true]);
    hurt(b.host.arena!, c.player, 999, { type: 'physical', by: b.player });
    extract(b);
    await until('payout', () => b.tx);
    expect([a.paid, b.paid]).toEqual([0n, 190_000_000n]);
    await empty();
    await keeper.idle();
    expect(journal.held(a.seat.room)).toEqual([]);
    chain.characters.delete(a.seat.character);
  });

  it('cannot make a report fail to end the match, and lets the others be paid first', async () => {
    const [a, b, c] = await match(3);
    await keeper.idle();
    chain.jammed.set(a.seat.character, 6);
    extract(a);
    await until('the exit', () => a.end);
    extract(b);
    await until('payout of the other', () => b.tx);
    expect([a.tx, b.paid]).toEqual(['', 95_000_000n]);
    await until('payout after all', () => a.tx);
    expect([a.paid, a.end!.reason, c.end, c.host.open]).toEqual([95_000_000n, 'extracted', null, true]);
    await c.host.incident();
    await empty();
    await keeper.idle();
    expect(chain.vault()).toBe(0n);
  });

  it('is left alone after a crash', async () => {
    const [book, vault] = [new Journal(':memory:'), new TestChain()];
    const owner = newWallet();
    book.openRoom('6');
    book.reserve('1', '6', owner);
    vault.stake(owner, '6', '1', STAKE);
    book.staked('1', STAKE, 'tx');
    vault.blocked.add(owner);
    await vault.settle([{ op: 'refund', room: '6', character: '1' }]);
    const queue = new Keeper(vault, book, 5);
    await giveBackOldMoney(vault, book, queue, () => {});
    await queue.idle();
    expect([book.held(), vault.characters.get('1')!.status]).toEqual([[], 'Owed']);
  });
});

describe('a place that was never taken', () => {
  it('still counts when others pay for given up places after all', async () => {
    const g = await sitDown();
    for (let i = 0; i < 9; i++) chain.stake(newWallet(), g.seat.room, `late${i}`, STAKE);
    const next = await new Guest().reserve();
    expect(next.seat.room).not.toBe(g.seat.room);
    for (const room of [...game.lobby.rooms]) await room.incident();
    await empty();
    for (let i = 0; i < 9; i++) chain.characters.delete(`late${i}`);
  });

  /** Runs `work` while the clock of the server is this far ahead. */
  const later = async (ms: number, work: () => Promise<unknown>) => {
    const now = Date.now;
    Date.now = () => now() + ms;
    await work().finally(() => (Date.now = now));
  };

  it('returns a stake that arrived although the player did not', async () => {
    const g = (await new Guest().reserve()).stake();
    await later(301_000, () => until('late stake to return', () => chain.wallets.get(g.wallet) === 0n));
    await empty();
  });

  it('is the same for whoever tries again, even when the first stake arrived after all', async () => {
    const g = (await new Guest().reserve()).stake();
    const again = await new Guest(g.wallet).reserve(g.seat.ticket);
    expect(again.seat).toEqual(g.seat);
    await again.enter();
    expect(again.host.has(g.wallet)).toBe(true);
    await again.host.incident();
    await empty();
  });

  it('is not the same for another wallet, nor when little time is left to pay for it', async () => {
    const g = await new Guest().reserve();
    expect((await new Guest().reserve(g.seat.ticket)).seat.character).not.toBe(g.seat.character);
    await later(200_000, async () => expect((await new Guest(g.wallet).reserve(g.seat.ticket)).seat.character).not.toBe(g.seat.character));
    await g.host.incident();
    await empty();
  });

  it('cannot be hoarded by one address', async () => {
    const guests = [];
    for (let i = 0; i < 12; i++) guests.push(await new Guest().reserve());
    expect(await post('seats', { wallet: newWallet(), cls: 'mage', name: 'Mira', look: PLAIN_LOOK })).toHaveProperty('error', expect.stringMatching(/several places/));
    // Trying again for a place one has already takes no other.
    expect((await new Guest(guests[0].wallet).reserve(guests[0].seat.ticket)).seat).toEqual(guests[0].seat);
    for (const room of [...game.lobby.rooms]) await room.incident();
    await empty();
  });

  it('cannot be entered any more once the stake is on its way back', async () => {
    const g = (await new Guest().reserve()).stake();
    const { host } = g;
    chain.lag = 200;
    const entering = g.enter();
    await new Promise((next) => setTimeout(next, 100));
    const ending = host.incident();
    await expect(entering).rejects.toThrow();
    chain.lag = 0;
    await ending;
    await until('refund', () => chain.wallets.get(g.wallet) === 0n);
    expect(host.has(g.wallet)).toBe(false);
    await empty();
  });

  it('is not taken away by a stranger who knows the wallet', async () => {
    const g = (await new Guest().reserve()).stake();
    const stranger = await new Guest(g.wallet).reserve();
    await g.enter();
    expect(g.host.has(g.wallet)).toBe(true);
    expect(stranger.seat.ticket).not.toBe(g.seat.ticket);
    await g.host.incident();
    await empty();
  });

  it('is given back when the page closed in the middle of joining', async () => {
    const g = (await new Guest().reserve()).stake();
    const { host } = g;
    // The stake is confirmed, but the connection never stands.
    await host.onAuth(null as never, { ticket: g.seat.ticket });
    const now = Date.now;
    Date.now = () => now() + 121_000;
    await until('refund', () => chain.wallets.get(g.wallet) === 0n).finally(() => (Date.now = now));
    await empty();
  });
});

describe('strangers', () => {
  it('cannot open rooms of their own', async () => {
    const answer = await fetch(`${url}/matchmake/create/arena`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    expect(answer.ok).toBe(false);
  });

  it('learn nothing about the money of a running match, and players only about their own', async () => {
    const [a, b] = await match(2);
    hurt(a.host.arena!, b.player, 999, { type: 'physical', by: a.player });
    await until('death message', () => b.end);
    await keeper.idle();
    const read = async (path: string) => (await fetch(`${url}/api/${path}`)).json();
    expect(await read(`rooms/${a.seat.room}`)).toMatchObject({ closed: false, records: [] });
    const own = (await read(`fighters/${b.seat.character}`)) as FighterHistory;
    expect(own.records.map((r) => r.kind)).toEqual(['stake', 'kill']);
    expect(JSON.stringify(own)).not.toContain(a.seat.character);
    a.host.incident();
    await empty();
    await keeper.idle();
    await until('history to open', async () => ((await read(`rooms/${a.seat.room}`)) as RoomHistory).records.length === 4);
  });
});

describe('connections', () => {
  it('keeps the character through a lost connection and lets it come back with the same state', async () => {
    const [a, b] = await match(2);
    a.player.health = 77;
    a.player.level = 4;
    const { id } = a.player;
    await a.room.leave(false);
    await until('server to notice', () => !a.player.connected);
    expect(b.view!.me.id).not.toBe(id);
    a.view = null;
    await a.enter();
    await until('snapshots to resume', () => a.view);
    expect(a.view!.me).toMatchObject({ id, health: 77, level: 4, money: STAKE.toString() });
    a.host.incident();
    await empty();
  });

  it('ignores broken messages', async () => {
    const [a] = await match(2);
    for (const m of [null, {}, { q: 'x' }, { q: 1, mx: NaN, mz: 0, ax: 0, az: 0 }]) a.room.send(CHANNEL.input, m);
    a.room.send(CHANNEL.cast, { slot: 9, ax: 0, az: 0 });
    a.room.send(CHANNEL.pick, 'all');
    a.view = null;
    await until('match to go on', () => a.view);
    a.host.incident();
    await empty();
  });
});

describe('after a crash', () => {
  it('learns from the chain what it was reporting in that moment', async () => {
    const [book, vault] = [new Journal(':memory:'), new TestChain()];
    const [winner, loser] = [newWallet(), newWallet()];
    book.openRoom('8');
    for (const [code, owner] of [['1', winner], ['2', loser]]) {
      book.reserve(code, '8', owner);
      vault.stake(owner, '8', code, STAKE);
      book.staked(code, STAKE, `stake-${code}`);
    }
    await vault.settle([{ op: 'start', room: '8' }, { op: 'kill', room: '8', killer: '1', victim: '2' }]);
    const queue = new Keeper(vault, book);
    await giveBackOldMoney(vault, book, queue, () => {});
    await queue.idle();
    expect(vault.wallets.get(winner)).toBe(STAKE);
    expect(book.history('8')!.records.map((r) => [r.kind, r.character, r.amount])).toEqual([
      ['stake', '1', '100000000'], ['stake', '2', '100000000'], ['kill', '1', '100000000'], ['refund', '1', '200000000'],
    ]);
  });

  it('lets only one server work with the same books', () => {
    const file = path.join(mkdtempSync(path.join(tmpdir(), 'arena-')), 'journal.db');
    const first = new Journal(file);
    expect(() => new Journal(file)).toThrow(/already using/);
    first.openRoom('1');
  });

  it('opens the history of a room that a restart cut off, even when it holds no money', async () => {
    const [book, vault] = [new Journal(':memory:'), new TestChain()];
    const owner = newWallet();
    book.openRoom('9');
    book.reserve('1', '9', owner);
    vault.stake(owner, '9', '1', STAKE);
    book.staked('1', STAKE, 'tx');
    const refund = { op: 'refund', room: '9', character: '1' } as const;
    book.apply([refund], await vault.settle([refund]));
    expect(book.history('9')).toMatchObject({ closed: false, records: [] });
    await giveBackOldMoney(vault, book, new Keeper(vault, book), () => {});
    expect(book.history('9')).toMatchObject({ closed: true, records: [{ kind: 'stake' }, { kind: 'refund' }] });
  });

  it('gives back whatever the chain still holds', async () => {
    const [book, vault] = [new Journal(':memory:'), new TestChain()];
    const owner = newWallet();
    book.openRoom('7');
    for (const code of ['1', '2', '3', '4']) book.reserve(code, '7', owner);
    for (const code of ['1', '2', '3']) vault.stake(owner, '7', code, STAKE);
    book.staked('1', STAKE, 'tx');
    book.staked('2', STAKE, 'tx');
    await vault.settle([{ op: 'refund', room: '7', character: '2' }]);
    const queue = new Keeper(vault, book);
    await giveBackOldMoney(vault, book, queue, () => {});
    await giveBackLateStakes(vault, book, queue, () => false);
    await queue.idle();
    expect(vault.vault()).toBe(0n);
    expect([...book.held(), ...book.reserved()].map((c) => c.code)).toEqual(['4']);
    expect(book.history('7')!.records.map((r) => [r.kind, r.character])).toEqual([
      ['stake', '1'], ['stake', '2'], ['stake', '3'], ['refund', '2'], ['refund', '1'], ['refund', '3'],
    ]);
  });
});
