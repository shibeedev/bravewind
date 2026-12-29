import type { EndMessage, EndReason, PublicConfig, RecordKind, Seat } from '@arena/shared';
import { refused } from '../match/link.ts';
import { Match } from '../match/match.ts';
import type { Theatre } from '../scene/theatre.ts';
import {
  heldNote, lobbyScreen, loginScreen, noticeScreen, resultScreen, roomScreen, roomsScreen, waitingScreen, walletBar, type LobbyChoice, type MessageLine,
} from '../ui/screens.ts';
import { loadConfig, loadFighter, loadRoom, loadRooms, reserveSeat } from './api.ts';
import { recall, remember } from './store.ts';
import { GET_VARIAL, hasVarial } from './varial.ts';
import { Unsure, Wallet } from './wallet.ts';

/**
 * The seat of the current fighter. Saved before anything is paid and kept until the server or the
 * chain says it is over, so a reload at any moment finds the way back.
 */
interface SavedSeat extends LobbyChoice {
  seat: Seat;
  wallet: string;
}
/** A fighter whose money may still be in the contract. */
interface OpenStake {
  room: string;
  character: string;
  wallet: string;
  /** Which contract holds it. A server can move on to a new one. */
  contract?: string;
  at: number;
  /** The money is known to be somebody else's by now, or on the ground. */
  lost?: boolean;
}

const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));
/** The server reads the chain through another node, which may be a moment behind. */
const ENTER_TRIES = 8;
/** A signed stake cannot reach the chain any more after this. */
const STAKE_EXPIRES_MS = 3 * 60_000;
/** How long the page itself waits for a stake nobody can tell about. */
const STAKE_WAIT_MS = 60_000;
const LOBBY_REFRESH_MS = 15_000;

function explain(error: unknown): string {
  const text = error instanceof Error ? error.message : String(error);
  if ((error as { name?: string })?.name === 'NotAllowedError' || /not allowed|timed out or was not|abort|cancel/i.test(text)) return 'Cancelled. Nothing was paid.';
  if (/balance is not sufficient|insufficient|Error\(Contract, #10\)/i.test(text)) return 'Your wallet does not hold enough test XLM. Sign out and in again to get more.';
  if (/Error\(Crypto/.test(text)) return 'The match server has moved to a new contract. Reload this page and try again.';
  if (/Error\(Contract, #4\)/.test(text)) return 'This room filled up in the last moment. Try again.';
  if (/Error\(Contract, #14\)/.test(text)) return 'That took too long and your place was given away. Try again.';
  if (/Error\(Contract, #15\)/.test(text)) return 'Your wallet still refuses the money. Close the offers it has open for XLM and try again.';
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
  private refresh: ReturnType<typeof setInterval> | undefined;

  constructor(theatre: Theatre, host: HTMLElement) {
    this.theatre = theatre;
    this.host = host;
    addEventListener('hashchange', () => void this.route());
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
    const reading = hash.startsWith('#/rooms');
    // A page opened to read the history must not take the seat away from the window that plays.
    if (this.wallet.restore()) await this.welcome(!reading);
    else this.login();
    if (reading) location.hash = hash;
  }

  private show(...screens: HTMLElement[]) {
    if (location.hash) history.replaceState(null, '', location.pathname + location.search);
    this.behind = screens;
    this.host.replaceChildren(...screens);
    this.host.scrollTop = 0;
  }

  // ---- wallet

  private login() {
    clearInterval(this.refresh);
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
    const varial = hasVarial().catch(() => false);
    const withVarial = enter(() => this.wallet.connectVarial(), 'Confirm in Varial.');
    this.show(loginScreen({
      create: enter(() => this.wallet.create(), 'Making your wallet and filling it with test money. About 20 seconds.'),
      signIn: enter(() => this.wallet.signIn(), 'Looking for your wallet.'),
      varial: async (line) => {
        if (await varial) return withVarial(line);
        window.open(GET_VARIAL, '_blank', 'noopener');
        line.tell('Varial is not in this browser yet. Its page is open in a new tab. Install it, then reload this page.');
      },
    }));
  }

  /** Signed in: back into a running match if there is one, otherwise to the lobby. */
  private async welcome(resume = true) {
    this.bar = walletBar(this.config.explorer, this.wallet.address!, {
      signOut: () => void this.wallet.signOut().finally(() => this.login()),
    });
    void this.refreshBalance();
    const saved = this.savedSeat;
    if (saved && resume) await this.resume(saved);
    else this.lobby();
  }

  /** Only the wallet that paid for a seat plays it. */
  private get savedSeat() {
    const saved = recall<SavedSeat>('seat');
    return saved?.wallet === this.wallet.address ? saved : null;
  }

  /** Back to a seat that is already paid for. */
  private async resume(saved: SavedSeat) {
    clearInterval(this.refresh);
    this.show(noticeScreen('One moment', 'Looking for your fighter.'));
    try {
      await this.enter(saved);
    } catch (error) {
      if (refused(error)) await this.fate(saved.seat);
      else if (/not confirmed/.test(String(error))) {
        // The page closed before the player confirmed. Should a stake arrive after all, it goes back.
        remember('seat', null);
        remember('unpaid', saved.seat.ticket);
        this.lobby();
      } else {
        this.show(noticeScreen('The match server is not answering', 'Your stake is safe in the contract, and your fighter keeps its place for two minutes.',
          ['Try again', () => void this.resume(saved)], ['To the lobby', () => this.lobby()]));
      }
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
    this.leaveMatch();
    this.result = null;
    this.theatre.enterLobby();
    const saved = this.savedSeat;
    const choice = saved ?? recall<LobbyChoice>('choice') ?? { cls: 'warrior', look: 'male' };
    const screen = lobbyScreen({ cls: choice.cls, look: choice.look }, {
      choose: (c) => {
        remember('choice', c);
        this.theatre.present(c.cls, c.look);
      },
      stake: (c, line) => this.stake(c, line),
      resume: saved ? () => void this.resume(saved) : undefined,
    });
    this.bar!.canSignOut(!saved);
    this.show(this.bar!.root, screen.root);
    void this.refreshBalance();
    void this.lookForStakes(screen.held);
    this.tellAway(screen.line);
    clearInterval(this.refresh);
    this.refresh = setInterval(() => void this.keepLobbyFresh(screen), LOBBY_REFRESH_MS);
  }

  private tellAway(line: MessageLine) {
    if (this.away) line.tell('The match server is not answering. You cannot enter right now.', true);
  }

  /** Notices when the server comes back, and when money can be taken back. */
  private async keepLobbyFresh(screen: ReturnType<typeof lobbyScreen>) {
    if (this.away) {
      this.away = (await loadConfig().catch(() => null))?.away ?? true;
      if (!this.away) screen.line.tell('');
    }
    if (!screen.held.querySelector('button:disabled')) await this.lookForStakes(screen.held);
  }

  private async stake(choice: LobbyChoice, line: MessageLine) {
    clearInterval(this.refresh);
    this.bar!.canSignOut(false);
    const wallet = this.wallet.address!;
    let saved: SavedSeat | null = null;
    try {
      line.tell('Finding you a room…');
      const seat = await reserveSeat({ wallet, ...choice, previous: recall<string>('unpaid') ?? undefined });
      remember('unpaid', null);
      this.away = false;
      saved = { seat, wallet, ...choice };
      remember('seat', saved);
      this.keepStake({ room: seat.room, character: seat.character, wallet, contract: this.config.contractId, at: Date.now() });
      line.tell(`Confirm ${this.wallet.signer === 'varial' ? 'in Varial' : 'with your fingerprint or face'}. Stellar then records your stake, about 10 seconds.`);
      await this.wallet.stake(seat);
    } catch (error) {
      // The second: this place is paid for already, by an earlier try whose answer got lost.
      const late = error instanceof Unsure || /Error\(Contract, #2\)/.test(String(error));
      if (!saved || !late || !(await this.stakeArrived(saved.seat.character, line))) {
        remember('seat', null);
        // The next try gets the same place.
        if (saved && !late) remember('unpaid', saved.seat.ticket);
        line.tell(late ? 'Stellar did not take the stake. Should it still arrive, you get it back on its own.' : explain(error), true);
        this.bar!.canSignOut(true);
        void this.refreshBalance();
        return;
      }
    }
    await this.resume(saved);
  }

  /** The answer got lost, so the chain itself is asked. */
  private async stakeArrived(character: string, line: MessageLine) {
    line.tell('Stellar has not answered yet. Checking whether your stake arrived…');
    for (const until = Date.now() + STAKE_WAIT_MS; Date.now() < until; await pause(3000)) {
      const record = await this.wallet.record(character).catch(() => null);
      if (record?.state === 'held') return true;
    }
    return false;
  }

  private get stakes() {
    return recall<OpenStake[]>('stakes') ?? [];
  }
  private keepStake(stake: OpenStake) {
    remember('stakes', [...this.stakes.filter((s) => s.character !== stake.character), stake]);
  }
  private dropStake(character: string) {
    remember('stakes', this.stakes.filter((s) => s.character !== character));
  }

  /** Money that is still in the contract from fights that did not end the usual way. */
  private async lookForStakes(host: HTMLElement) {
    const notes: HTMLElement[] = [];
    const playing = this.savedSeat?.seat.character;
    for (const stake of this.stakes) {
      if (stake.wallet !== this.wallet.address || stake.character === playing) continue;
      const record = await this.wallet.record(stake.character, stake.contract).catch(() => null);
      if (!record) continue;
      if (record.state === 'closed' || (record.state === 'unknown' && Date.now() - stake.at > STAKE_EXPIRES_MS)) this.dropStake(stake.character);
      if (record.state !== 'held' || (stake.lost && !record.loose && Date.now() < record.freeAt)) continue;
      notes.push(heldNote({ ...record, character: stake.character }, this.away, async (line) => {
        line.tell('Asking the contract. About 20 seconds.');
        try {
          await this.wallet.reclaim(stake.character, stake.contract);
          this.dropStake(stake.character);
          line.tell('Done. The money is back in your wallet.');
          await this.refreshBalance();
          return true;
        } catch (error) {
          line.tell(explain(error), true);
          return false;
        }
      }));
    }
    host.replaceChildren(...notes);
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
      line: (until) => waiting.line(until),
      started: () => {
        this.theatre.leaveLobby();
        this.theatre.lookAt(this.theatre.stage.center.x, this.theatre.stage.center.z);
        this.show(match.hud.root);
        document.body.classList.add('fighting');
        void this.refreshBalance();
      },
      over: (m) => this.finish(m),
      settled: (tx) => void this.settled(saved.seat.character, tx),
      gone: (elsewhere) => {
        this.leaveMatch();
        if (!elsewhere) void this.fate(saved.seat);
        else this.show(noticeScreen('Opened in another window', 'Your fighter is being played there.', ['Play here instead', () => void this.resume(saved)]));
      },
      giveUp: () => this.lobby(),
    });
    this.leaveMatch();
    this.match = match;
    this.theatre.present(saved.cls, saved.look);
    this.bar!.canSignOut(false);
    try {
      for (let i = 1; ; i++) {
        try {
          await match.link.open();
          void this.refreshBalance();
          return;
        } catch (error) {
          if (i === ENTER_TRIES || !/not confirmed/.test(String(error))) throw error;
          await pause(1500);
        }
      }
    } catch (error) {
      if (this.match === match) this.leaveMatch();
      throw error;
    }
  }

  private leaveMatch() {
    document.body.classList.remove('fighting');
    this.match?.close();
    this.match = null;
  }

  private finish(m: EndMessage) {
    document.body.classList.remove('fighting');
    remember('seat', null);
    const stake = this.stakes.find((s) => s.character === m.character);
    if (stake && m.paid === '0') this.keepStake({ ...stake, lost: true });
    this.result = resultScreen(m, this.config.explorer, { again: () => this.lobby() });
    this.match?.hud.root.remove();
    this.bar!.canSignOut(true);
    this.show(this.bar!.root, this.result.root);
    void this.refreshBalance();
    if (m.reason !== 'killed') void this.waitForPayment(m);
  }

  private async settled(character: string, tx: string, amount?: string) {
    this.result?.settled(tx, amount);
    void this.refreshBalance();
    // The wallet may have refused the money. Then the lobby offers it again. The first answers can
    // come from a node that is a moment behind.
    for (let i = 0; i < 5; i++) {
      const record = await this.wallet.record(character).catch(() => null);
      if (record?.state === 'closed') return this.dropStake(character);
      if (record?.state === 'held' && record.owed) return this.result?.owed(tx);
      await pause(2000);
    }
  }

  /**
   * The message about the payment can get lost with the connection. The room's history has it too.
   * A dropped purse comes back when the room closes, unless somebody picks it up.
   */
  private async waitForPayment(m: EndMessage) {
    const { result } = this;
    const dropped = m.paid === '0';
    for (let i = 0; (dropped || i < 20) && this.result === result; i++) {
      await pause(dropped ? 8000 : 4000);
      const own = await loadFighter(m.character).catch(() => null);
      if (own?.records.some((r) => r.kind === 'pick' && r.other === m.character)) return;
      const paid = own?.records.find((r) => r.kind === 'extract' || r.kind === 'refund' || r.kind === 'return');
      if (!paid) continue;
      if (this.result === result) void this.settled(m.character, paid.tx, paid.amount);
      return;
    }
    if (this.result === result) result?.slow();
  }

  /** The fight ended while this browser was away. The room's history tells how, a few seconds later. */
  private async fate(seat: Seat) {
    remember('seat', null);
    this.show(noticeScreen('One moment', 'Finding out what happened to your fighter.'));
    const reasons: Partial<Record<RecordKind, EndReason>> = { kill: 'killed', fall: 'disconnected', extract: 'extracted', refund: 'incident', return: 'disconnected' };
    for (let i = 0; i < 5; i++) {
      const own = await loadFighter(seat.character).catch(() => null);
      const last = own?.records.findLast((r) => (r.kind === 'kill' ? r.other : r.character) === seat.character);
      const dropped = own?.records.some((r) => r.kind === 'fall');
      const reason = last && (dropped && last.kind === 'refund' ? 'disconnected' : reasons[last.kind]);
      if (own && last && reason) {
        const paid = reason === 'extracted' || reason === 'incident';
        this.finish({
          reason: reason === 'incident' && own.characters < 2 ? 'cancelled' : reason,
          held: (BigInt(last.amount) + BigInt(last.fee)).toString(), paid: paid ? last.amount : '0', fee: last.fee, room: seat.room,
          character: seat.character, level: 1, seconds: 0,
        });
        if (last.kind === 'extract' || last.kind === 'refund' || last.kind === 'return') void this.settled(seat.character, last.tx, last.amount);
        return;
      }
      await pause(2000);
    }
    this.lobby();
  }

  // ---- history pages

  private async route() {
    const fighting = () => document.body.classList.contains('fighting');
    if (fighting() || !this.config) return;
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
    if (fighting() || !location.hash.startsWith('#/rooms')) return;
    this.host.replaceChildren(...(this.bar ? [this.bar.root] : []), screen);
    this.host.scrollTop = 0;
  }
}
