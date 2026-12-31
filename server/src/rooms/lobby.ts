import { randomBytes } from 'node:crypto';
import { RULES, type Seat, type SeatRequest } from '@arena/shared';
import type { Chain } from '../money/chain.ts';
import type { Journal } from '../money/journal.ts';
import type { Keeper } from '../money/keeper.ts';
import type { BotOptions } from './bot.ts';
import type { ArenaRoom } from './room.ts';

/** A place in a room, from the moment it is promised until the character is gone. */
export interface SeatEntry extends SeatRequest {
  code: string;
  ticket: string;
  reservedAt: number;
  /** The network address that asked for it. */
  from: string;
  /** Played by the server. */
  bot: boolean;
}

/** How long a place is kept, and how long the contract takes a stake for it. */
export const PLACE_MS = 5 * 60_000;

/** What every room shares. */
export interface Services {
  chain: Chain;
  journal: Journal;
  keeper: Keeper;
  stake: bigint;
  /** Places one network address may hold without having paid. */
  unpaid: number;
  /** Opens a new match room and returns it. */
  open: (code: string) => Promise<ArenaRoom>;
  bot?: BotOptions;
}

/** A code the chain has never seen: random, so nobody can guess who is who. */
export const newCode = () => BigInt(`0x${randomBytes(8).toString('hex')}`).toString();

/**
 * Finds a room for everybody who wants to play. There is no matchmaking: whoever waits for a rival gets
 * the next player, and otherwise the first room with a free place is it.
 */
export class Lobby {
  readonly rooms = new Set<ArenaRoom>();
  private last: Promise<unknown> = Promise.resolve();
  private stopping = false;
  private readonly services: Services;

  constructor(services: Services) {
    this.services = services;
  }

  /** The place a stake would pay for, while it is still promised. */
  isPromised(wallet: string, room: string, character: string) {
    const g = [...this.rooms].find((r) => r.code === room)?.promised(character);
    return g?.wallet === wallet;
  }

  /** One at a time, so two requests cannot take the same last place. */
  async reserve(request: SeatRequest, from: string): Promise<Seat> {
    if (this.stopping) throw new Error('The match server is stopping. Try again in a minute.');
    await this.settleEarlier(request.wallet);
    const next = this.last.then(() => this.place(request, from));
    this.last = next.catch(() => {});
    return next;
  }

  /**
   * Right after a death the chain may still count the old character, and would refuse a new one in the
   * same room. Its report is a few seconds away.
   */
  private async settleEarlier(wallet: string) {
    const { journal } = this.services;
    const pending = () => journal.aliveOf(wallet).some((c) => [...this.rooms].some((r) => r.code === c.room && !r.has(wallet)));
    for (let i = 0; i < 50 && pending(); i++) await new Promise((next) => setTimeout(next, 250));
  }

  private async hasSpace(room: ArenaRoom, wallet: string) {
    if (!room.open || room.taken >= RULES.roomSize || room.has(wallet)) return false;
    // A stake can arrive in the last moment, when we no longer count the place. The contract does.
    const alive = await this.services.chain.alive(room.code).catch(() => 0);
    return room.open && alive + room.promisedCount < RULES.roomSize;
  }

  /** Promises a place in a room, and writes it down before anybody can pay for it. */
  promise(room: ArenaRoom, request: SeatRequest, from: string, bot = false): Seat {
    const seat: SeatEntry = { ...request, code: newCode(), ticket: randomBytes(24).toString('base64url'), reservedAt: Date.now(), from, bot };
    this.services.journal.reserve(seat.code, room.code, seat.wallet);
    room.promise(seat);
    return this.seatOf(room, seat);
  }

  private seatOf(room: ArenaRoom, { code, ticket, wallet, reservedAt }: SeatEntry): Seat {
    const until = Math.floor((reservedAt + PLACE_MS) / 1000);
    return { room: room.code, character: code, match: room.roomId, ticket, until, permit: this.services.chain.permit(wallet, room.code, code, until) };
  }

  private async place({ previous, ...request }: SeatRequest, from: string): Promise<Seat> {
    const { journal, open, unpaid } = this.services;
    // The contract takes one character of a wallet per room, so a second one would wait in a room of its own.
    if ([...this.rooms].some((r) => r.has(request.wallet))) {
      throw new Error('This wallet already has a fighter in another window. Go on there, or use another wallet here. If you closed that window, try again in two minutes.');
    }
    // A place costs nothing until it is paid. So whoever tries again gets the same one, and nobody many.
    for (const r of this.rooms) {
      const same = previous && r.renew(previous, request);
      if (same) return this.seatOf(r, same);
    }
    if ([...this.rooms].reduce((n, r) => n + r.promisedTo(from), 0) >= unpaid) throw new Error('You have several places waiting for a stake. Try again in a few minutes.');
    let room: ArenaRoom | undefined;
    const rooms = [...this.rooms].sort((a, b) => Number(b.waiting) - Number(a.waiting));
    for (const r of rooms) if (!room && (await this.hasSpace(r, request.wallet))) room = r;
    if (!room) {
      const code = newCode();
      journal.openRoom(code);
      room = await open(code);
      this.rooms.add(room);
    }
    return this.promise(room, request, from);
  }

  /** Ends every match and gives all money back: used when the server has to stop. */
  async shutDown() {
    this.stopping = true;
    await this.last;
    await Promise.all([...this.rooms].map((room) => room.incident()));
    await this.services.keeper.idle();
  }
}
