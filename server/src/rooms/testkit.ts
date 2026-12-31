import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { Client, type Room } from '@colyseus/sdk';
import { Keypair, StrKey } from '@stellar/stellar-sdk';
import { CHANNEL, GATES, PLAIN_LOOK, type EndMessage, type PublicConfig, type Seat, type Snapshot, type WaitingMessage } from '@arena/shared';
import { vi } from 'vitest';
import { startGame, type GameOptions } from '../game.ts';
import { TestChain } from '../money/testchain.ts';
import { Journal } from '../money/journal.ts';
import { Keeper } from '../money/keeper.ts';
import type { ArenaRoom } from './room.ts';

// Rooms look after things once a second, and later on a busy computer. What gets stuck is still found by `until`.
vi.setConfig({ testTimeout: 15_000 });

export const STAKE = 100_000_000n;
export const newWallet = () => StrKey.encodeContract(Keypair.random().rawPublicKey());
export const until = async (what: string, ok: () => unknown, ms = 4000) => {
  for (let i = 0; i < ms / 10; i++) {
    if (await ok()) return;
    await new Promise((next) => setTimeout(next, 10));
  }
  throw new Error(`timed out waiting for: ${what}`);
};

/** The whole server on a free port and an in-memory chain, and guests who play over the network. */
export async function openHouse(chain = new TestChain(), extra: Partial<GameOptions> = {}) {
  const journal = new Journal(':memory:');
  const keeper = new Keeper(chain, journal, 50);
  const probe = createServer().listen(0);
  const { port } = probe.address() as AddressInfo;
  await new Promise((done) => probe.close(done));
  const url = `http://127.0.0.1:${port}`;
  const game = await startGame({
    http: createServer(), port, chain, journal, keeper, stake: STAKE, relay: async () => ({ hash: 'x' }), config: {} as PublicConfig, perMinute: 1000, unpaid: 12, ...extra,
  });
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
  const empty = () => until('rooms to close', () => game.lobby.rooms.size === 0);
  /** Leaves through the open exit at once. */
  const extract = (g: Guest) => {
    const gate = GATES[g.host.arena!.exit.open];
    Object.assign(g.player, { x: gate.x, z: gate.z, stood: { x: gate.x, z: gate.z }, leaving: 9.99, noticeAt: Infinity });
  };
  return { chain, journal, keeper, game, url, post, Guest, sitDown, empty, extract };
}
