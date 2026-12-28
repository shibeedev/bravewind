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
  private readonly services: Services;

  constructor(services: Services) {
    this.services = services;
  }

  /** One at a time, so two requests cannot take the same last place. */
  reserve(request: SeatRequest): Promise<Seat> {
    const next = this.last.then(() => this.place(request));
    this.last = next.catch(() => {});
    return next;
  }

  private async place(request: SeatRequest): Promise<Seat> {
    const { journal, open } = this.services;
    for (const room of this.rooms) room.releasePromise(request.wallet);
    let room = [...this.rooms].find((r) => r.open && r.taken < RULES.roomSize && !r.has(request.wallet));
    if (!room) {
      const code = newCode();
      journal.openRoom(code);
      room = await open(code);
      this.rooms.add(room);
    }
    const seat: SeatEntry = { ...request, code: newCode(), ticket: randomBytes(24).toString('base64url'), reservedAt: Date.now() };
    journal.reserve(seat.code, room.code, seat.wallet);
    room.promise(seat);
    return { room: room.code, character: seat.code, match: room.roomId, ticket: seat.ticket };
  }

  /** Ends every match and gives all money back: used when the server has to stop. */
  async shutDown() {
    await Promise.all([...this.rooms].map((room) => room.incident()));
    await this.services.keeper.idle();
  }
}
