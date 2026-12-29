import { randomBytes } from 'node:crypto';
import { RULES, type Seat, type SeatRequest } from '@arena/shared';
import type { Chain } from '../money/chain.ts';
import type { Journal } from '../money/journal.ts';
import type { Keeper } from '../money/keeper.ts';
import type { ArenaRoom } from './room.ts';

/** A place in a room, from the moment it is promised until the character is gone. */
export interface SeatEntry extends SeatRequest {
  code: string;
  ticket: string;
  reservedAt: number;
}

/** How long a place can be paid for. Leaves room for a clock that is some minutes off. */
const PERMIT_SECONDS = 600;

/** What every room shares. */
export interface Services {
  chain: Chain;
  journal: Journal;
  keeper: Keeper;
  stake: bigint;
  /** Opens a new match room and returns it. */
  open: (code: string) => Promise<ArenaRoom>;
}

/** A code the chain has never seen: random, so nobody can guess who is who. */
export const newCode = () => BigInt(`0x${randomBytes(8).toString('hex')}`).toString();

/** Finds a room for everybody who wants to play. There is no matchmaking: the first room with a free place is it. */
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
  async reserve(request: SeatRequest): Promise<Seat> {
    if (this.stopping) throw new Error('The match server is stopping. Try again in a minute.');
    await this.settleEarlier(request.wallet);
    const next = this.last.then(() => this.place(request));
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
    // A place that was given up can still be paid for a while. The contract counts it, so we have to as well.
    const alive = await this.services.chain.alive(room.code).catch(() => 0);
    return room.open && alive + room.promisedCount < RULES.roomSize;
  }

  private async place({ previous, ...request }: SeatRequest): Promise<Seat> {
    const { chain, journal, open } = this.services;
    if (previous) for (const r of this.rooms) r.releasePromise(previous);
    let room: ArenaRoom | undefined;
    for (const r of this.rooms) if (!room && (await this.hasSpace(r, request.wallet))) room = r;
    if (!room) {
      const code = newCode();
      journal.openRoom(code);
      room = await open(code);
      this.rooms.add(room);
    }
    const seat: SeatEntry = { ...request, code: newCode(), ticket: randomBytes(24).toString('base64url'), reservedAt: Date.now() };
    journal.reserve(seat.code, room.code, seat.wallet);
    room.promise(seat);
    const until = Math.floor(seat.reservedAt / 1000) + PERMIT_SECONDS;
    return {
      room: room.code, character: seat.code, match: room.roomId, ticket: seat.ticket,
      until, permit: chain.permit(seat.wallet, room.code, seat.code, until),
    };
  }

  /** Ends every match and gives all money back: used when the server has to stop. */
  async shutDown() {
    this.stopping = true;
    await this.last;
    await Promise.all([...this.rooms].map((room) => room.incident()));
    await this.services.keeper.idle();
  }
}
