import type { EndMessage, EndReason, PublicConfig, RecordKind, Seat } from '@arena/shared';
import { refused } from '../match/link.ts';
import { Match } from '../match/match.ts';
import type { Theatre } from '../scene/theatre.ts';
import {
  heldNote, lobbyScreen, loginScreen, noticeScreen, resultScreen, roomScreen, roomsScreen, waitingScreen, walletBar, type LobbyChoice, type MessageLine,
} from '../ui/screens.ts';
import { loadConfig, loadRoom, loadRooms, reserveSeat } from './api.ts';
import { recall, remember } from './store.ts';
import { Wallet } from './wallet.ts';

/** A seat this browser paid for, kept so a reload finds the way back. */
interface SavedSeat extends LobbyChoice {
  seat: Seat;
}
/** A fighter whose money may still be in the contract. */
interface OpenStake {
  room: string;
  character: string;
}

const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));
/** The server reads the chain through another node, which may be a moment behind. */
const ENTER_TRIES = 8;

function explain(error: unknown): string {
  const text = error instanceof Error ? error.message : String(error);
  if ((error as { name?: string })?.name === 'NotAllowedError' || /not allowed|timed out or was not|abort/i.test(text)) return 'Cancelled. Nothing was paid.';
  if (/balance is not sufficient|insufficient|Error\(Contract, #10\)/i.test(text)) return 'Your wallet does not hold enough test XLM. Sign out and make a new one.';
  return text;
}

/** Leads the player from login to lobby, match and result. */
export class Game {
  private readonly theatre: Theatre;
  private readonly host: HTMLElement;
  private config!: PublicConfig;
  private away = false;
  private wallet!: Wallet;
  private match: Match | null = null;
  private bar: ReturnType<typeof walletBar> | null = null;
  private result: ReturnType<typeof resultScreen> | null = null;
  /** What was on screen before the history pages covered it. */
  private behind: HTMLElement[] = [];

  constructor(theatre: Theatre, host: HTMLElement) {
    this.theatre = theatre;
    this.host = host;
  }

  async start() {
    try {
      ({ config: this.config, away: this.away } = await loadConfig());
    } catch (error) {
      this.show(noticeScreen('The match server is away', `${explain(error)} Start it and try again.`, ['Try again', () => void this.start()]));
      return;
    }
    this.wallet = new Wallet(this.config);
    const { hash } = location;
    addEventListener('hashchange', () => void this.route());
    if (await this.wallet.restore()) await this.welcome();
    else this.login();
    if (hash.startsWith('#/rooms')) location.hash = hash;
  }

  private show(...screens: HTMLElement[]) {
    if (location.hash) history.replaceState(null, '', location.pathname + location.search);
    this.behind = screens;
    this.host.replaceChildren(...screens);
    this.host.scrollTop = 0;
  }

  // ---- wallet

  private login() {
    this.bar = null;
    const enter = (work: () => Promise<void>, doing: string) => async (line: MessageLine) => {
      line.tell(doing);
      try {
        await work();
        await this.welcome();
      } catch (error) {
        line.tell(explain(error).replace(' Nothing was paid.', ''), true);
      }
    };
    this.show(loginScreen({
      create: enter(() => this.wallet.create(), 'Making your wallet and filling it with test money. About 20 seconds.'),
      signIn: enter(() => this.wallet.signIn(), 'Looking for your wallet.'),
    }));
  }

  /** Signed in: back into a running match if there is one, otherwise to the lobby. */
  private async welcome() {
    this.bar = walletBar(this.config.explorer, this.wallet.address!, {
      signOut: () => void this.wallet.signOut().then(() => this.login()),
    });
    const saved = recall<SavedSeat>('seat');
    if (saved && !this.away) await this.resume(saved);
    else this.lobby();
  }

  /** Back to a seat that is already paid for. */
  private async resume(saved: SavedSeat) {
    this.show(noticeScreen('One moment', 'Looking for your fighter.'));
    try {
      await this.enter(saved);
    } catch (error) {
      if (refused(error)) await this.fate(saved.seat);
      else this.show(noticeScreen('The match server is not answering', 'Your stake is safe in the contract, and your fighter keeps its place for two minutes.', ['Try again', () => void this.resume(saved)]));
    }
  }

  private async refreshBalance() {
    try {
      const balance = await this.wallet.balance();
      this.bar?.balance(balance);
      this.match?.hud.wallet(balance);
    } catch {
      // Shown again at the next visit of the lobby.
    }
  }

  // ---- lobby and stake

  private lobby() {
    this.match?.close();
    this.match = null;
    this.result = null;
    this.theatre.enterLobby();
    const choice = recall<LobbyChoice>('choice') ?? { cls: 'warrior', look: 'male' };
    const screen = lobbyScreen(choice, {
      choose: (c) => {
        remember('choice', c);
        this.theatre.present(c.cls, c.look);
      },
      stake: (c, line) => this.stake(c, line),
    });
    if (this.away) screen.line.tell('The match server is not answering. You cannot enter right now.', true);
    this.show(this.bar!.root, screen.root);
    void this.refreshBalance();
    void this.lookForStakes(screen.held);
  }

  private async stake(choice: LobbyChoice, line: MessageLine) {
    try {
      line.tell('Finding you a room…');
      const seat = await reserveSeat({ wallet: this.wallet.address!, ...choice });
      const saved: SavedSeat = { seat, ...choice };
      line.tell('Confirm with your fingerprint or face. Stellar then records your stake, about 10 seconds.');
      this.keepStake(seat);
      await this.wallet.stake(seat.room, seat.character);
      remember('seat', saved);
      await this.resume(saved);
    } catch (error) {
      line.tell(explain(error), true);
      void this.refreshBalance();
    }
  }

  private keepStake({ room, character }: OpenStake) {
    remember('stakes', [...(recall<OpenStake[]>('stakes') ?? []).filter((s) => s.character !== character), { room, character }]);
  }
  private dropStake(character: string) {
    remember('stakes', (recall<OpenStake[]>('stakes') ?? []).filter((s) => s.character !== character));
  }

  /** Money that is still in the contract from fights that ended badly for the server or the browser. */
  private async lookForStakes(host: HTMLElement) {
    host.replaceChildren();
    for (const stake of recall<OpenStake[]>('stakes') ?? []) {
      const record = await this.wallet.record(stake.character).catch(() => undefined);
      if (record === null) this.dropStake(stake.character);
      if (!record) continue;
      host.append(heldNote({ ...stake, ...record }, this.away, async (line) => {
        line.tell('Asking the contract. About 20 seconds.');
        try {
          await this.wallet.reclaim(stake.character);
          this.dropStake(stake.character);
          line.tell('Done. The money is back in your wallet.');
          await this.refreshBalance();
        } catch (error) {
          line.tell(explain(error), true);
        }
      }));
    }
  }

  // ---- match

  private async enter(saved: SavedSeat) {
    const waiting = waitingScreen({ cancel: () => match.link.cancel() });
    let shown = false;
    const match = new Match(this.theatre, saved.seat, saved.cls, saved.look, {
      waiting: (m) => {
        waiting.update(m);
        if (!shown) this.show(this.bar!.root, waiting.root);
        shown = true;
      },
      started: () => {
        this.theatre.leaveLobby();
        this.theatre.lookAt(this.theatre.stage.center.x, this.theatre.stage.center.z);
        this.show(match.hud.root);
        document.body.classList.add('fighting');
        void this.refreshBalance();
      },
      over: (m) => this.finish(m),
      settled: (tx) => this.settled(saved.seat.character, tx),
      gone: (elsewhere) => {
        if (elsewhere) {
          this.leaveMatch();
          this.show(noticeScreen('Opened in another window', 'Your fighter is being played there.', ['Play here instead', () => void this.welcome()]));
        } else void this.fate(saved.seat);
      },
    });
    try {
      for (let i = 1; ; i++) {
        try {
          await match.link.open();
          break;
        } catch (error) {
          if (i === ENTER_TRIES || !/not confirmed/.test(String(error))) throw error;
          await pause(1500);
        }
      }
    } catch (error) {
      match.close();
      throw error;
    }
    this.match = match;
  }

  private leaveMatch() {
    document.body.classList.remove('fighting');
    this.match?.close();
    this.match = null;
  }

  private finish(m: EndMessage) {
    const { match } = this;
    document.body.classList.remove('fighting');
    remember('seat', null);
    if (m.paid === '0') this.dropStake(m.character);
    this.result = resultScreen(m, this.config.explorer, { again: () => this.lobby() });
    match?.hud.root.remove();
    this.show(this.bar!.root, this.result.root);
    void this.refreshBalance();
    if (m.paid !== '0') void this.waitForPayment(m);
  }

  private settled(character: string, tx: string) {
    this.dropStake(character);
    this.result?.settled(tx);
    void this.refreshBalance();
  }

  /** The message about the payment can get lost with the connection. The room's history has it too. */
  private async waitForPayment(m: EndMessage) {
    const { result } = this;
    for (let i = 0; i < 20 && this.result === result; i++) {
      await pause(4000);
      const room = await loadRoom(m.room).catch(() => null);
      const paid = room?.records.find((r) => r.character === m.character && (r.kind === 'extract' || r.kind === 'refund'));
      if (!paid) continue;
      if (this.result === result) this.settled(m.character, paid.tx);
      return;
    }
  }

  /** The fight ended while this browser was away. The room's history tells how. */
  private async fate(seat: Seat) {
    this.leaveMatch();
    remember('seat', null);
    const room = await loadRoom(seat.room).catch(() => null);
    const last = room?.records.findLast((r) => (r.kind === 'kill' ? r.other : r.character) === seat.character);
    const reasons: Partial<Record<RecordKind, EndReason>> = { kill: 'killed', fall: 'disconnected', extract: 'extracted', refund: 'incident' };
    const reason = last && reasons[last.kind];
    if (!last || !reason) {
      this.lobby();
      return;
    }
    const paid = reason === 'extracted' || reason === 'incident';
    const end: EndMessage = {
      reason, held: (BigInt(last.amount) + BigInt(last.fee)).toString(), paid: paid ? last.amount : '0', fee: last.fee, room: seat.room,
      character: seat.character, level: 1, seconds: 0,
    };
    this.finish(end);
    if (paid) this.settled(seat.character, last.tx);
  }

  // ---- history pages

  private async route() {
    if (document.body.classList.contains('fighting')) return;
    const [, rooms, room] = location.hash.split('/');
    if (rooms !== 'rooms') {
      this.host.replaceChildren(...this.behind);
      return;
    }
    let screen: HTMLElement;
    try {
      screen = room ? roomScreen(await loadRoom(room), this.config.explorer, this.config.contractId) : roomsScreen(await loadRooms());
    } catch (error) {
      screen = noticeScreen('No history right now', explain(error), ['Back', () => (location.hash = '')]);
    }
    this.host.replaceChildren(...(this.bar ? [this.bar.root] : []), screen);
    this.host.scrollTop = 0;
  }
}
