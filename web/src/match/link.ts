import { Client, type Room } from '@colyseus/sdk';
import {
  CHANNEL, RULES, type CastMessage, type EndMessage, type InputMessage, type Seat, type SettledMessage, type Snapshot, type WaitingMessage,
} from '@arena/shared';
import { SERVER_URL } from '../app/api.ts';

export interface LinkHandlers {
  waiting(m: WaitingMessage): void;
  snapshot(m: Snapshot): void;
  end(m: EndMessage): void;
  settled(m: SettledMessage): void;
  /** The connection broke. The character is given up at `until`. */
  lost(until: number): void;
  back(): void;
  /** The server does not know this seat any more, or it was opened in another window. */
  gone(elsewhere: boolean): void;
}

/** A running match sends something every 66 ms. This much silence means the line is dead. */
const SILENCE_MS = 4000;
const RETRY_MS = 1000;
/** One attempt to connect may not eat up the time the character has left. */
const ATTEMPT_MS = 8000;
const TAKEN_OVER = 4000;
/** The library's code for a room that does not exist any more. */
const NO_SUCH_ROOM = 522;
/** The server will never take this seat again. Any other failure is worth another try. */
export const refused = (error: unknown) =>
  (error as { code?: unknown }).code === NO_SUCH_ROOM || /no longer available/.test(String((error as Error)?.message));
const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));

/** The connection to a match. Comes back on its own with the same ticket when it breaks. */
export class Link {
  private room: Room | null = null;
  private closed = false;
  private ended = false;
  private heardAt = 0;
  private cancelled = false;
  private readonly seat: Seat;
  private readonly on: LinkHandlers;
  private readonly watch: ReturnType<typeof setInterval>;

  constructor(seat: Seat, on: LinkHandlers) {
    this.seat = seat;
    this.on = on;
    this.watch = setInterval(() => {
      if (this.room && this.heardAt && !this.ended && performance.now() - this.heardAt > SILENCE_MS) this.drop();
    }, 500);
  }

  /** Throws when the server refuses the seat or cannot be reached. */
  async open() {
    const joining = this.join();
    const late = pause(ATTEMPT_MS).then(() => {
      throw new Error('The match server is not answering.');
    });
    await Promise.race([joining, late]);
  }

  /** The newest connection counts, also one that arrives after its attempt was given up. */
  private async join() {
    const room = await new Client(SERVER_URL).joinById(this.seat.match, { ticket: this.seat.ticket });
    room.reconnection.enabled = false;
    if (this.closed) {
      void room.leave();
      return;
    }
    this.room = room;
    this.heardAt = 0;
    const { on } = this;
    room.onMessage(CHANNEL.waiting, (m: WaitingMessage) => on.waiting(m));
    room.onMessage(CHANNEL.snapshot, (m: Snapshot) => {
      this.heardAt = performance.now();
      on.snapshot(m);
    });
    room.onMessage(CHANNEL.end, (m: EndMessage) => {
      this.ended = true;
      on.end(m);
    });
    room.onMessage(CHANNEL.settled, (m: SettledMessage) => on.settled(m));
    room.onLeave((code) => {
      if (this.room !== room) return;
      this.room = null;
      if (this.closed || this.ended) return;
      if (code === TAKEN_OVER) void this.replaced();
      else void this.comeBack();
    });
    if (this.cancelled) this.send(CHANNEL.cancel);
  }

  /** Another connection has the seat: our own second attempt, or another window. */
  private async replaced() {
    await pause(1500);
    if (!this.room && !this.closed) this.on.gone(true);
  }

  private drop() {
    const { room } = this;
    this.room = null;
    void room?.leave().catch(() => {});
    void this.comeBack();
  }

  private async comeBack() {
    const until = Date.now() + RULES.reconnectSeconds * 1000;
    this.on.lost(until);
    while (!this.closed) {
      try {
        if (!this.room) await this.open();
        if (!this.closed) this.on.back();
        return;
      } catch (error) {
        if (this.closed) return;
        if (refused(error)) {
          this.on.gone(false);
          return;
        }
      }
      await pause(RETRY_MS);
    }
  }

  private send(channel: string, message?: unknown) {
    if (this.room?.connection.isOpen) this.room.send(channel, message);
  }
  input(m: InputMessage) {
    this.send(CHANNEL.input, m);
  }
  cast(m: CastMessage) {
    this.send(CHANNEL.cast, m);
  }
  pick(id: number) {
    this.send(CHANNEL.pick, id);
  }
  drink() {
    this.send(CHANNEL.drink);
  }
  /** Also holds when the line is dead right now. */
  cancel() {
    this.cancelled = true;
    this.send(CHANNEL.cancel);
  }

  close() {
    this.closed = true;
    clearInterval(this.watch);
    void this.room?.leave().catch(() => {});
    this.room = null;
  }
}
