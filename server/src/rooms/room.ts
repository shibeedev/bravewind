import { Room, type Client } from '@colyseus/core';
import {
  CHANNEL, RULES, STEP, SNAPSHOT_EVERY, type CastMessage, type EndMessage, type EndReason, type InputMessage, type Seat, type SeatRequest,
  type SettledMessage, type WaitingMessage,
} from '@arena/shared';
import { Arena } from '../arena/arena.ts';
import { Brain } from '../arena/brain.ts';
import type { Leave, Player } from '../arena/types.ts';
import { snapshots } from '../arena/view.ts';
import { feeOf, txOf } from '../money/chain.ts';
import { newBot } from './bot.ts';
import { PLACE_MS, type Lobby, type SeatEntry, type Services } from './lobby.ts';

/** A signed stake cannot reach the chain any more after this. */
const LATE_STAKE_MS = 2 * 60_000;
/** The contract opens reclaim after ten silent minutes, so a sign of life goes out well before. */
const BEAT_MS = 4 * 60_000;
const MESSAGES_PER_SECOND = 90;
/** How often the chain is asked for the stake of a bot: one node can be a ledger behind the one that took it. */
const LOOKS = 10;

type State = 'promised' | 'waiting' | 'playing' | 'gone';
interface Guest extends SeatEntry {
  state: State;
  client: Client | null;
  player: Player | null;
  awaySince: number;
  paidAt: number;
  /** Knows that its time is almost up. */
  warned: boolean;
  /** A running look at the chain, so a flood of attempts costs only one. */
  check: Promise<void> | null;
}

export interface RoomOptions {
  code: string;
  lobby: Lobby;
  services: Services;
}

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) < 1e6;

/**
 * One match room: seats, connections and the clock around an Arena. Money movements go to the
 * keeper in the order they happen.
 */
export class ArenaRoom extends Room {
  code = '';
  open = true;
  arena: Arena | null = null;
  private guests = new Map<string, Guest>();
  private checks = new Set<Promise<void>>();
  private lobby!: Lobby;
  private services!: Services;
  private steps = 0;
  private lag = 0;
  private beatAt = 0;
  private startedAt = 0;
  /** The only one who waits, and when a bot is announced, or joins once it is. */
  private alone: Guest | null = null;
  private botAt = 0;
  /** The countdown is over, and the player knows. */
  private botDue = false;
  private brain: Brain | null = null;

  onCreate(options: RoomOptions) {
    this.code = options.code;
    this.lobby = options.lobby;
    this.services = options.services;
    this.autoDispose = false;
    this.maxMessagesPerSecond = MESSAGES_PER_SECOND;
    this.beatAt = Date.now() + BEAT_MS;
    this.onMessage(CHANNEL.input, (client, m: InputMessage) => {
      if (finite(m?.q) && finite(m.mx) && finite(m.mz) && finite(m.ax) && finite(m.az)) {
        this.withPlayer(client, (p) => this.arena!.input(p, m));
      }
    });
    this.onMessage(CHANNEL.cast, (client, m: CastMessage) => {
      if ([0, 1, 2, 3].includes(m?.slot) && finite(m.ax) && finite(m.az)) this.withPlayer(client, (p) => this.arena!.cast(p, m));
    });
    this.onMessage(CHANNEL.pick, (client, id: number) => {
      if (finite(id)) this.withPlayer(client, (p) => this.arena!.pick(p, id));
    });
    this.onMessage(CHANNEL.drink, (client) => this.withPlayer(client, (p) => this.arena!.drink(p)));
    this.onMessage(CHANNEL.cancel, (client) => {
      const g = this.guestOf(client);
      if (g?.state === 'waiting') this.giveBack(g, 'cancelled');
    });
    this.setSimulationInterval((ms) => this.advance(ms), STEP * 1000);
  }

  // ---- places

  get active() {
    return [...this.guests.values()].filter((g) => g.state !== 'gone');
  }
  get taken() {
    return this.active.length;
  }
  get promisedCount() {
    return this.active.filter((g) => g.state === 'promised').length;
  }
  /** Whether a wallet has a paid character in here. */
  has(wallet: string) {
    return this.active.some((g) => g.wallet === wallet && g.state !== 'promised');
  }
  /** There is never more than one. */
  private get bot() {
    return this.active.find((g) => g.bot);
  }
  /** Somebody has paid and waits for a rival, and there is no fight yet. */
  get waiting() {
    return !this.arena && this.active.some((g) => g.state === 'waiting' && g.client);
  }
  promised(code: string) {
    return this.active.find((g) => g.code === code && g.state === 'promised');
  }

  promise(seat: SeatEntry) {
    this.guests.set(seat.ticket, { ...seat, state: 'promised', client: null, player: null, awaySince: 0, paidAt: 0, warned: false, check: null });
  }

  /** The same place for somebody who tries again, while there is time enough left to pay for it. */
  renew(ticket: string, { wallet, cls, name, look }: SeatRequest) {
    const g = this.guests.get(ticket);
    if (g?.state !== 'promised' || g.wallet !== wallet || Date.now() - g.reservedAt > PLACE_MS / 2) return undefined;
    return Object.assign(g, { cls, name, look });
  }

  promisedTo(from: string) {
    return this.active.filter((g) => g.state === 'promised' && g.from === from).length;
  }

  /** The place ran out. If a stake arrived after all, it goes back. */
  private checkPromise(g: Guest): Promise<void> {
    g.state = 'gone';
    const check = this.returnLateStake(g).then((found) => {
      // A stake may still be on its way: look once more when it can no longer arrive. After that,
      // the journal remembers the seat and the next start of the server looks again.
      if (!found) setTimeout(() => void this.returnLateStake(g), LATE_STAKE_MS).unref();
    });
    return this.track(check);
  }

  /** When everything is given back, that waits for this too. */
  private track(check: Promise<void>) {
    this.checks.add(check);
    void check.finally(() => this.checks.delete(check));
    return check;
  }

  private async returnLateStake(g: Guest): Promise<boolean> {
    const { chain, journal, keeper, stake } = this.services;
    const real = await chain.character(g.code).catch(() => null);
    if (!real || journal.character(g.code)?.status !== 'reserved') return false;
    journal.staked(g.code, stake, await txOf(chain, 'stake', this.code, g.code));
    keeper.add({ op: 'refund', room: this.code, character: g.code });
    return true;
  }

  // ---- connections

  /** Lets in whoever has the ticket of a seat whose stake the chain confirms, also after a lost connection. */
  async onAuth(_client: Client, options: { ticket?: string }) {
    const g = this.guests.get(String(options?.ticket));
    if (!g || g.state === 'gone') throw new Error('This seat is no longer available.');
    if (g.state === 'promised') await (g.check ??= this.confirmStake(g).finally(() => (g.check = null)));
    return g.ticket;
  }

  private async confirmStake(g: Guest) {
    const { chain, journal, stake } = this.services;
    const c = await chain.character(g.code);
    if (!c || c.status !== 'Alive' || c.owner !== g.wallet || c.room !== this.code || c.balance !== stake) {
      throw new Error('The stake is not confirmed on Stellar yet.');
    }
    const tx = await txOf(chain, 'stake', this.code, g.code);
    // The place may have run out meanwhile, and the stake may be on its way back.
    if (g.state === 'gone') throw new Error('This seat is no longer available.');
    journal.staked(g.code, stake, tx);
    g.state = 'waiting';
    g.paidAt = Date.now();
    // Counts as away until the connection stands. It may never do.
    g.awaySince = Date.now();
  }

  onJoin(client: Client, _options: unknown, ticket: string) {
    const g = this.guests.get(ticket);
    if (!g || g.state === 'gone') return void client.leave(4001);
    const old = g.client;
    g.client = client;
    client.userData = { ticket };
    if (old && old !== client) old.leave(4000);
    if (g.player) this.arena!.reconnect(g.player);
    else if (this.arena) this.enter(g);
    else this.startWhenReady();
  }

  onLeave(client: Client) {
    const g = this.guestOf(client);
    if (!g) return;
    g.client = null;
    g.awaySince = Date.now();
    if (g.state === 'playing' && g.player) this.arena?.disconnect(g.player);
  }

  private guestOf(client: Client) {
    const g = this.guests.get((client.userData as { ticket?: string } | undefined)?.ticket ?? '');
    return g?.client === client ? g : undefined;
  }

  private withPlayer(client: Client, act: (p: Player) => void) {
    const player = this.guestOf(client)?.player;
    if (player && this.arena) act(player);
  }

  // ---- match

  /** Real players who have paid and wait. */
  private get waitingPlayers() {
    return this.active.filter((g) => g.state === 'waiting' && !g.bot);
  }

  private startWhenReady() {
    const { bot, waitingPlayers: players } = this;
    const here = players.filter((g) => g.client).length;
    if (here >= RULES.playersToStart) {
      if (bot) this.dismiss(bot);
      return this.start(players);
    }
    const botIn = bot && Math.max(0, Math.ceil((this.botAt - Date.now()) / 1000));
    // Whoever has paid but lost the connection counts: then nobody is alone.
    if (bot?.state === 'waiting' && botIn === 0 && here === 1 && players.length === 1) return this.start([...players, bot]);
    const message: WaitingMessage = { players: players.length, needed: RULES.playersToStart, ...(bot && { botIn }) };
    for (const g of players) g.client?.send(CHANNEL.waiting, message);
  }

  private start(guests: Guest[]) {
    const { keeper, stake } = this.services;
    const room = this.code;
    keeper.add({ op: 'start', room });
    this.startedAt = Date.now();
    this.arena = new Arena({
      stake,
      onLeave: (p, how, held) => this.finish(p, how, held),
      ledger: {
        kill: (killer, victim) => keeper.add({ op: 'kill', room, killer, victim }),
        fall: (character) => keeper.add({ op: 'fall', room, character }),
        pick: (from, to) => keeper.add({ op: 'pick', room, from, to }),
        extract: (character) => keeper.add({ op: 'extract', room, character }, (tx) => this.settled(character, tx)),
      },
    });
    for (const g of guests) this.enter(g);
  }

  private enter(g: Guest) {
    const arena = this.arena!;
    const player = arena.join(g.code, g.cls, g.name, g.look);
    g.state = 'playing';
    g.player = player;
    if (g.bot) {
      this.brain = new Brain(arena.map, {
        input: (m) => arena.input(player, m), cast: (m) => arena.cast(player, m), pick: (id) => arena.pick(player, id), drink: () => arena.drink(player),
      });
    } else if (!g.client) arena.disconnect(player);
  }

  private advance(ms: number) {
    this.lag = Math.min(this.lag + ms / 1000, 0.25);
    while (this.arena && this.lag >= STEP) {
      this.lag -= STEP;
      this.brain?.step();
      this.arena.tick();
      if (++this.steps % SNAPSHOT_EVERY === 0) this.broadcastViews();
    }
    if (this.steps % 30 === 0 || !this.arena) this.housekeeping();
  }

  private broadcastViews() {
    const clients = new Map([...this.guests.values()].map((g) => [g.player, g.client]));
    const bot = this.bot?.player;
    for (const [player, view] of snapshots(this.arena!)) {
      if (player === bot) this.brain!.see(view);
      else clients.get(player)?.send(CHANNEL.snapshot, view);
    }
  }

  private housekeeping() {
    const now = Date.now();
    for (const g of this.active) {
      // A bot is looked after below.
      if (g.bot) continue;
      if (g.state === 'promised' && now - g.reservedAt > PLACE_MS) this.checkPromise(g);
      const away = g.state === 'waiting' && !g.client && g.awaySince > 0;
      if (away && now - g.awaySince > RULES.reconnectSeconds * 1000) this.giveBack(g, 'cancelled');
    }
    this.endLongStays(now);
    this.lookAfterBot(now);
    if (now >= this.beatAt && this.active.some((g) => g.state !== 'promised')) {
      this.beatAt = now + BEAT_MS;
      this.services.keeper.add({ op: 'beat', room: this.code });
    }
    if (this.open && this.guests.size > 0 && this.active.length === 0) this.close();
  }

  /** After two hours the contract lets a wallet take its money back alone, so nobody plays that long. */
  private endLongStays(now: number) {
    const left = (g: Guest) => g.paidAt / 1000 + RULES.staySeconds - now / 1000;
    for (const g of this.active) {
      if (g.state === 'waiting' && now / 1000 - g.paidAt / 1000 >= RULES.waitSeconds) this.giveBack(g, 'cancelled');
      if (g.state !== 'playing' || !g.player) continue;
      if (left(g) <= 0) {
        this.arena!.ledger.extract(g.code);
        this.arena!.remove(g.player, 'late');
      } else if (!g.warned && g.client && left(g) <= RULES.stayWarnSeconds) {
        g.warned = true;
        g.player.notices.push({ n: 'lastMinutes', seconds: Math.ceil(left(g)) });
      }
    }
    for (const [id, l] of this.arena?.loot ?? []) {
      const owner = l.ref.kind === 'money' && [...this.guests.values()].find((g) => g.code === l.from);
      if (!owner || left(owner) > 0) continue;
      this.arena!.loot.delete(id);
      this.services.keeper.add({ op: 'return', room: this.code, character: owner.code });
    }
  }

  // ---- bot

  /** Brings a bot to whoever waits alone for too long, and takes it out when no player is left. */
  private lookAfterBot(now: number) {
    const options = this.services.bot;
    if (!options) return;
    const { bot } = this;
    if (this.arena) {
      if (bot && this.active.every((g) => g.bot)) this.dismiss(bot);
      return;
    }
    const players = this.waitingPlayers;
    const alone = players.length === 1 ? players[0] : null;
    if (alone !== this.alone) {
      this.alone = alone;
      this.botAt = now + options.after;
      if (bot) {
        this.dismiss(bot);
        this.startWhenReady();
      }
      return;
    }
    // While the connection is lost nobody would hear of a bot, and no match may start.
    if (!alone?.client || now < this.botAt) return;
    if (!bot) {
      const seat = this.lobby.promise(this, { ...newBot(), wallet: options.purse.wallet }, 'bot', true);
      this.botAt = now + options.joins;
      this.botDue = false;
      void this.track(this.bringBot(this.guests.get(seat.ticket)!, seat));
      this.startWhenReady();
    } else if (!this.botDue) {
      this.botDue = true;
      this.startWhenReady();
    }
  }

  /** Pays for the place of the bot like a player does. Whatever goes wrong, the player just waits on and its money comes back. */
  private async bringBot(g: Guest, seat: Seat) {
    const { purse, after } = this.services.bot!;
    try {
      await purse.stake(seat);
      for (let i = 1; g.state === 'promised'; i++) {
        await this.confirmStake(g).catch((error) => {
          if (i === LOOKS || g.state !== 'promised') throw error;
          return new Promise((next) => setTimeout(next, 1000));
        });
      }
    } catch (error) {
      console.warn(`[server] A bot could not join room ${this.code}: ${String(error).slice(0, 200)}`);
    }
    const failed = g.state === 'promised';
    if (!failed && g.state !== 'gone') {
      if (this.botDue) this.startWhenReady();
      return;
    }
    // The stake may be on the chain although nobody needs it any more, or although it seemed to fail.
    const check = this.checkPromise(g);
    if (failed) {
      this.botAt = Date.now() + after;
      this.startWhenReady();
    }
    await check;
  }

  /** The bot is not needed any more. A stake that is still on its way is returned by `bringBot` when it arrives. */
  private dismiss(g: Guest) {
    if (g.state === 'promised') g.state = 'gone';
    else this.giveBack(g, 'cancelled');
  }

  // ---- endings

  private end(g: Guest, reason: EndReason, held: bigint, paid: bigint) {
    const message: EndMessage = {
      reason, held: held.toString(), paid: paid.toString(), fee: (reason === 'extracted' || reason === 'late' ? held - paid : 0n).toString(),
      room: this.code, character: g.code, level: g.player?.level ?? 1,
      seconds: this.startedAt ? Math.round((this.arena?.time ?? 0) - (g.player?.joinedAt ?? 0)) : 0,
    };
    g.state = 'gone';
    if (g.bot) this.brain = null;
    g.client?.send(CHANNEL.end, message);
  }

  private finish(p: Player, how: Leave, held: bigint) {
    const g = [...this.guests.values()].find((x) => x.player === p);
    if (g) this.end(g, how, held, how === 'extracted' || how === 'late' ? held - feeOf(held) : 0n);
  }

  /** Tells a player that the payout is on the chain. */
  private settled(character: string, tx: string) {
    const message: SettledMessage = { tx };
    [...this.guests.values()].find((g) => g.code === character)?.client?.send(CHANNEL.settled, message);
  }

  /** Pays a character's balance back without a fee. */
  private giveBack(g: Guest, reason: 'cancelled' | 'incident', held = g.player?.money ?? this.services.stake) {
    this.end(g, reason, held, held);
    this.services.keeper.add({ op: 'refund', room: this.code, character: g.code }, (tx) => this.settled(g.code, tx));
  }

  /**
   * The match cannot go on: everybody gets the money back. When the chain refused a report, that is
   * what the chain has on record, not what the match believes. Resolves once every payment is queued.
   */
  async incident(refused = false) {
    if (!this.open) return;
    for (const g of this.active) {
      if (g.state !== 'promised') this.giveBack(g, 'incident', refused ? (this.services.journal.character(g.code)?.balance ?? 0n) : undefined);
      else if (g.bot) this.dismiss(g);
      else this.checkPromise(g);
    }
    if (refused) this.arena?.loot.clear();
    this.close('refund');
    await Promise.all(this.checks);
  }

  /** Money nobody picked up returns to whoever dropped it, minus the fee, or in full when a match ends early. Then the room is over. */
  private close(op: 'return' | 'refund' = 'return') {
    this.open = false;
    this.lobby.rooms.delete(this);
    const { keeper, journal } = this.services;
    for (const l of this.arena?.loot.values() ?? []) {
      if (l.ref.kind === 'money') keeper.add({ op, room: this.code, character: l.from });
    }
    this.arena = null;
    void keeper.idle(this.code).then(() => {
      journal.closeRoom(this.code);
      // Players may still be looking at their result: the connection ends a little later.
      this.clock.setTimeout(() => void this.disconnect(), 3000);
    });
  }
}
