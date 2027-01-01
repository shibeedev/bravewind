import { CLASS_IDS, PLAIN_LOOK, cleanName, readLook, type ClassId, type EndMessage, type EndReason, type PublicConfig, type RecordKind, type Seat } from '@arena/shared';
import { sound, type SoundId } from '../audio/sound.ts';
import { refused } from '../match/link.ts';
import { Lesson } from '../match/lesson.ts';
import { Match } from '../match/match.ts';
import type { SceneId } from '../scene/scenes.ts';
import type { Fighter, Theatre } from '../scene/theatre.ts';
import { createScreen, skinScreen, type Persona } from '../ui/create.ts';
import { xlm } from '../ui/format.ts';
import { STEPS, guideScreen } from '../ui/guide.ts';
import type { LoadingBar, MessageLine } from '../ui/parts.ts';
import {
  heldNote, installVarial, lobbyScreen, loginScreen, noPasskeys, noticeScreen, otherAccount, resultScreen, roomScreen, roomsScreen, settings, switchNetwork,
  topBar, waitingScreen,
} from '../ui/screens.ts';
import { loadConfig, loadFighter, loadRoom, loadRooms, reserveSeat } from './api.ts';
import { recall, remember } from './store.ts';
import { GET_VARIAL, OtherAccount, hasVarial, otherNetwork } from './varial.ts';
import { Unsure, Wallet } from './wallet.ts';

/**
 * The seat of the current fighter. Saved before anything is paid and kept until the server or the
 * chain says it is over, so a reload at any moment finds the way back.
 */
interface SavedSeat extends Persona {
  cls: ClassId;
  seat: Seat;
  wallet: string;
}
/** The fighter of a wallet, as this browser remembers it. */
interface SavedPersona extends Persona {
  /** Past the page that makes it. Until then the wallet comes back to that page. */
  ready: boolean;
  /** What the faucet gave this wallet, in stroops. It gives only once. */
  got?: string;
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
/** A signed stake cannot reach the chain any more after this. The server promises a place for 5 minutes. */
const STAKE_EXPIRES_MS = 6 * 60_000;
/** How long the page itself waits for a stake nobody can tell about. */
const STAKE_WAIT_MS = 60_000;
const LOBBY_REFRESH_MS = 15_000;
const RETRY_MS = 3000;
/** The place behind each kind of result. */
const ENDINGS: Record<EndReason, SceneId> = {
  extracted: 'out', late: 'out', killed: 'dead', fell: 'dropped', disconnected: 'dropped', cancelled: 'waiting', incident: 'waiting',
};
/** What each kind of result sounds like. */
const JINGLES: Record<EndReason, SoundId> = {
  extracted: 'win', late: 'win', killed: 'lose', fell: 'lose', disconnected: 'lose', cancelled: 'coins', incident: 'coins',
};
/** The place was given away before the stake arrived, so nothing was paid. */
const PLACE_GONE = /Error\(Contract, #(4|14)\)|only pays for playing/;
/** Everything the game itself, the server and Varial say is short. What is not comes from deep inside. */
const PLAIN = /^[^{}\n]{1,160}$/;

function explain(error: unknown): string {
  const text = error instanceof Error ? error.message : String(error);
  if ((error as { name?: string })?.name === 'NotAllowedError' || /not allowed|timed out or was not|abort|cancel/i.test(text)) return 'Cancelled. Nothing was paid.';
  if (/balance is not sufficient|insufficient|Error\(Contract, #10\)/i.test(text)) return 'Your wallet does not hold enough test XLM. Press the button again and it is filled up.';
  if (/Error\(Crypto/.test(text)) return 'The match server has just moved to a new contract. Press the button again.';
  if (PLACE_GONE.test(text)) return 'Your place was given away before the stake arrived. Nothing was paid. Press the button again.';
  if (/Error\(Contract, #15\)/.test(text)) return 'Your wallet still refuses the money. Close the offers it has open for XLM and try again.';
  if (PLAIN.test(text) && !/Error\(|fetch/.test(text)) return text;
  console.error(error);
  return 'Stellar did not answer as it should. Try again in a moment.';
}

/** Leads the player from login to lobby, match and result. */
export class Game {
  private readonly theatre: Theatre;
  private readonly host: HTMLElement;
  private config!: PublicConfig;
  private away = false;
  private wallet!: Wallet;
  /** Kept here too, because a browser may refuse to remember it. */
  private persona!: SavedPersona;
  private match: Match | null = null;
  private lesson: Lesson | null = null;
  private bar: ReturnType<typeof topBar> | null = null;
  private result: ReturnType<typeof resultScreen> | null = null;
  /** What was on screen before the history pages covered it, and the place behind it. */
  private behind: HTMLElement[] = [];
  private place: [SceneId, Fighter?] = ['gate'];
  private refresh: ReturnType<typeof setInterval> | undefined;

  constructor(theatre: Theatre, host: HTMLElement) {
    this.theatre = theatre;
    this.host = host;
    sound.middle = theatre.stage.center;
    sound.music('menu');
    addEventListener('hashchange', () => void this.route());
  }

  async start() {
    for (let told = false; !this.config; told = true) {
      try {
        ({ config: this.config, away: this.away } = await loadConfig());
      } catch {
        if (!told) this.notice('The match server is away', 'The game goes on by itself as soon as it answers.');
        await pause(RETRY_MS);
      }
    }
    this.wallet = new Wallet(this.config);
    const { hash } = location;
    const reading = hash.startsWith('#/rooms');
    // A page opened to read the history must not take the seat away from the window that plays.
    if (this.wallet.restore()) await this.welcome(!reading);
    else this.login();
    if (reading) location.hash = hash;
  }

  /** Puts a page on screen, and the place of the village that belongs to it behind it. */
  private show(place: [SceneId, Fighter?] | null, ...screens: HTMLElement[]) {
    if (location.hash) history.replaceState(null, '', location.pathname + location.search);
    this.lesson?.close();
    this.lesson = null;
    this.behind = screens;
    this.host.replaceChildren(...screens);
    this.host.scrollTop = 0;
    sound.load();
    if (!place) return;
    this.place = place;
    this.theatre.show(...place);
  }
  private notice(...text: Parameters<typeof noticeScreen>) {
    const screen = noticeScreen(...text);
    this.show(['gate'], screen);
    return screen;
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
    const withVarial = enter(async () => {
      // First, because Varial asks again for every network.
      await this.untilOnTestNet();
      await this.wallet.connectVarial();
    }, 'Confirm in the window of Varial. If you do not see it, look behind this one.');
    const install = () => installVarial(GET_VARIAL, {
      // A page only sees an extension that was there when it was loaded.
      done: () => {
        remember('entering', true);
        location.reload();
      },
    });
    const withPasskey = (work: () => Promise<void>, doing: string) => async (line: MessageLine) => {
      if (window.isSecureContext && 'PublicKeyCredential' in window) return enter(work, doing)(line);
      noPasskeys({ varial: () => screen.varial.click() });
    };
    const screen = loginScreen({
      create: withPasskey(() => this.wallet.create(), 'Making your wallet. About 10 seconds.'),
      signIn: withPasskey(() => this.wallet.signIn(), 'Looking for your wallet.'),
      varial: async (line) => {
        if (await varial) return withVarial(line);
        window.open(GET_VARIAL, '_blank', 'noopener');
        install();
      },
    });
    this.show(['gate'], screen.root);
    if (!recall('entering')) return;
    remember('entering', null);
    void varial.then((here) => (here ? screen.varial.click() : install()));
  }

  /** Only the player can change the network of Varial. The game shows how, and goes on once it is done. */
  private async untilOnTestNet() {
    const network = await otherNetwork();
    if (!network) return;
    let left = false;
    const close = switchNetwork(network, () => (left = true));
    try {
      while (!left && (await otherNetwork())) await pause(500);
    } finally {
      close();
    }
    if (left) throw new Error('Cancelled.');
  }

  /** Signed in: back into a running match if there is one, otherwise to the lobby. A new wallet needs a fighter first. */
  private async welcome(resume = true) {
    this.persona = this.recallPersona();
    this.bar = topBar(this.config.explorer, this.wallet.address!, {
      signOut: () => void this.wallet.signOut().finally(() => this.login()),
      settings: () => settings(this.theatre.stage.quality, { quality: (quality) => this.theatre.setQuality(quality) }),
    });
    const saved = this.savedSeat;
    if (saved && resume) {
      void this.refreshBalance();
      await this.resume(saved);
    } else this.lobby();
  }

  /** Only the wallet that paid for a seat plays it. */
  private get savedSeat() {
    const saved = recall<SavedSeat>('seat');
    return saved?.wallet === this.wallet.address ? { ...saved, look: readLook(saved.look) ?? PLAIN_LOOK } : null;
  }

  // ---- the fighter of a wallet

  private recallPersona(): SavedPersona {
    const saved = recall<SavedPersona>(`fighter:${this.wallet.address}`);
    return { ready: saved?.ready ?? false, got: saved?.got, name: cleanName(saved?.name), look: readLook(saved?.look) ?? PLAIN_LOOK };
  }
  private changePersona(change: Partial<SavedPersona>) {
    this.persona = { ...this.persona, ...change };
    remember(`fighter:${this.wallet.address}`, this.persona);
  }

  private create() {
    clearInterval(this.refresh);
    const { wallet } = this;
    const address = wallet.address!;
    const mirror = (look: Persona['look']): [SceneId, Fighter] => ['mirror', { cls: 'warrior', look }];
    const start = this.persona;
    const screen = createScreen(start, {
      change: (now) => {
        this.changePersona(now);
        this.place = mirror(now.look);
        this.theatre.show(...this.place);
      },
      fill: async (line) => {
        screen.faucet('filling');
        line.tell('');
        try {
          const before = await wallet.balance();
          await wallet.fill();
          // The node that is asked may be a moment behind.
          let now = await wallet.balance();
          for (let i = 0; i < 8 && now === before; i++) {
            await pause(1500);
            now = await wallet.balance();
          }
          if (wallet.address !== address) return;
          this.bar!.balance(now);
          if (now === before) throw new Error('The money has not arrived yet. Try again in a minute.');
          this.changePersona({ got: (now - before).toString() });
          screen.faucet('filled', xlm(now - before));
        } catch (error) {
          screen.faucet('dry', wallet.faucetGives);
          line.tell(explain(error), true);
        }
      },
      start: (now) => {
        this.changePersona({ ...now, ready: true });
        this.guide();
      },
    });
    this.bar!.ready(false);
    this.bar!.canSignOut(true);
    if (start.got) screen.faucet('filled', xlm(start.got));
    else screen.faucet('dry', wallet.faucetGives);
    this.show(mirror(start.look), this.bar!.root, screen.root);
    void this.refreshBalance().then((balance) => {
      if (balance && !this.persona.got && wallet.address === address && wallet.affords(balance)) screen.faucet('had', xlm(balance));
    });
  }

  private guide() {
    let picked = false;
    const screen = guideScreen({
      step: (id) => {
        picked = true;
        lesson.start(id);
      },
      done: () => this.lobby(),
    });
    this.show(null, this.bar!.root, screen.root);
    const lesson = new Lesson(this.theatre, { cls: 'warrior', look: this.persona.look }, (id) => {
      if (picked) return;
      const next = STEPS[(STEPS.findIndex((s) => s.id === id) + 1) % STEPS.length].id;
      screen.show(next);
      lesson.start(next);
    });
    this.lesson = lesson;
    lesson.start(STEPS[0].id);
  }

  private skin() {
    const [, fighter] = this.place;
    const wear = (look: Persona['look']): [SceneId, Fighter] => ['mirror', { cls: fighter!.cls, look }];
    const { look } = this.persona;
    const screen = skinScreen(look, {
      change: (now) => {
        this.changePersona({ look: now });
        this.place = wear(now);
        this.theatre.show(...this.place);
      },
      back: () => this.lobby(),
    });
    this.show(wear(look), this.bar!.root, screen);
  }

  /** Back to a seat that is already paid for. */
  private async resume(saved: SavedSeat) {
    clearInterval(this.refresh);
    this.notice('One moment', 'Looking for your fighter.');
    let away: HTMLElement | null = null;
    for (let told = false; ; told = true) {
      try {
        return await this.enter(saved);
      } catch (error) {
        const waiting = () => this.behind[0] === away;
        if (told && !waiting()) return;
        if (refused(error)) return this.fate(saved);
        if (/not confirmed/.test(String(error))) {
          // The page closed before the player confirmed. Should a stake arrive after all, it goes back.
          remember('seat', null);
          remember('unpaid', saved.seat.ticket);
          return this.lobby();
        }
        if (!told) {
          away = this.notice('The match server is not answering',
            'Your stake is safe in the contract, and your fighter keeps its place for two minutes. The game keeps trying.', ['To the lobby', () => this.lobby()]);
        }
        await pause(RETRY_MS);
        if (!waiting()) return;
      }
    }
  }

  private async refreshBalance() {
    try {
      const balance = await this.wallet.balance();
      this.bar?.balance(balance);
      return balance;
    } catch {
      // Shown again at the next visit of the lobby.
      return null;
    }
  }

  // ---- lobby and stake

  private lobby(news = '') {
    this.leaveMatch();
    this.result = null;
    const saved = this.savedSeat;
    if (!saved && !this.persona.ready) return this.create();
    const { look } = saved ?? this.persona;
    const chosen = saved?.cls ?? recall<{ cls: ClassId }>('choice')?.cls;
    const camp = (cls: ClassId): [SceneId, Fighter] => ['camp', { cls, look }];
    const start = CLASS_IDS.find((id) => id === chosen) ?? 'warrior';
    const screen = lobbyScreen(start, {
      choose: (cls) => {
        remember('choice', { cls });
        this.place = camp(cls);
        this.theatre.show(...this.place);
      },
      skin: () => this.skin(),
      stake: (cls, line, bar) => this.stake(cls, line, bar),
      resume: saved ? () => void this.resume(saved) : undefined,
    });
    this.bar!.ready(true);
    this.bar!.canSignOut(!saved);
    this.show(camp(start), this.bar!.root, screen.root);
    void this.refreshBalance();
    void this.lookForStakes(screen.held);
    if (news) screen.line.tell(news);
    else this.tellAway(screen.line);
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

  private async stake(cls: ClassId, line: MessageLine, bar: LoadingBar, again = false): Promise<void> {
    clearInterval(this.refresh);
    this.bar!.canSignOut(false);
    const wallet = this.wallet.address!;
    let saved: SavedSeat | null = null;
    const varial = this.wallet.signer === 'varial';
    try {
      if (varial) await this.untilOnTestNet();
      line.tell('Finding you a room…');
      bar.to(0.2, 3);
      // The server may use a new contract since this page was opened.
      const { config } = await loadConfig();
      this.config = this.wallet.config = config;
      await this.wallet.prepare(() => {
        line.tell('Filling your wallet with test money. About half a minute.');
        bar.to(0.3, 30);
      });
      const { name, look } = this.persona;
      const seat = await reserveSeat({ wallet, cls, name, look, previous: recall<string>('unpaid') ?? undefined });
      remember('unpaid', null);
      this.away = false;
      saved = { seat, wallet, cls, name, look };
      remember('seat', saved);
      this.keepStake({ room: seat.room, character: seat.character, wallet, contract: this.config.contractId, at: Date.now() });
      line.tell(`${again ? 'Your place was given away, so here is a new one. ' : ''}Confirm ${varial
        ? 'in the window of Varial. If you do not see it, look behind this one.'
        : 'with your fingerprint or face.'}`);
      bar.to(0.4, 12);
      await this.wallet.stake(seat, () => {
        line.tell('Stellar is recording your stake. About 20 seconds.');
        bar.to(0.95, 25);
      });
    } catch (error) {
      // The second: this place is paid for already, by an earlier try whose answer got lost.
      const gone = PLACE_GONE.test(String(error));
      const late = !gone && (error instanceof Unsure || /Error\(Contract, #2\)/.test(String(error)));
      if (!saved || !late || !(await this.stakeArrived(saved.seat.character, line))) {
        remember('seat', null);
        // The next try gets the same place.
        if (saved && !late && !gone) remember('unpaid', saved.seat.ticket);
        if (gone && !again) return this.stake(cls, line, bar, true);
        if (error instanceof OtherAccount) this.offerAccount(error.message);
        line.tell(error instanceof OtherAccount ? '' : late ? 'Stellar did not take the stake. Should it still arrive, you get it back on its own.' : explain(error), true);
        this.bar!.canSignOut(true);
        void this.refreshBalance();
        return;
      }
    }
    await this.resume(saved);
  }

  /** The account that signed in here is gone from Varial, so the one it has now can take over. */
  private offerAccount(address: string) {
    otherAccount(this.wallet.address!, address, {
      change: () => void this.wallet.connectVarial().then(() => this.welcome(), () => this.wallet.signOut().finally(() => this.login())),
    });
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
      if (stake.wallet !== this.wallet.address) continue;
      const record = await this.wallet.record(stake.character, stake.contract).catch(() => null);
      if (!record) continue;
      // A fighter one can still return to is not offered here, until the contract gives its money back.
      if (stake.character === playing && !(record.state === 'held' && Date.now() >= record.freeAt)) continue;
      if (record.state === 'closed' || (record.state === 'unknown' && Date.now() - stake.at > STAKE_EXPIRES_MS)) this.dropStake(stake.character);
      if (record.state !== 'held' || (stake.lost && !record.loose && Date.now() < record.freeAt)) continue;
      notes.push(heldNote({ ...record, character: stake.character }, this.away, async (line) => {
        line.tell('Asking the contract. About 20 seconds.');
        try {
          await this.wallet.reclaim(stake.character, stake.contract);
          this.dropStake(stake.character);
          const done = 'Done. The money is back in your wallet.';
          if (stake.character === playing) {
            remember('seat', null);
            this.lobby(done);
          } else line.tell(done);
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
    const fighter: Fighter = { cls: saved.cls, look: saved.look };
    let waiting: ReturnType<typeof waitingScreen> | null = null;
    const match = new Match(this.theatre, saved.seat, fighter, {
      waiting: (m) => {
        if (!waiting) {
          this.theatre.show('waiting', fighter);
          waiting = waitingScreen(this.theatre.portrait(), { cancel: () => match.link.cancel() });
          this.show(['waiting', fighter], this.bar!.root, waiting.root);
        }
        waiting.update(m);
      },
      line: (until) => waiting?.line(until),
      started: () => {
        this.theatre.leave();
        this.theatre.lookAt(this.theatre.stage.center.x, this.theatre.stage.center.z);
        this.show(null, match.hud.root);
        document.body.classList.add('fighting');
        sound.play('enter');
        sound.music('match');
        void this.refreshBalance();
      },
      over: (m) => this.finish(m, { ...fighter, worn: match.worn }),
      settled: (tx) => void this.settled(saved.seat.character, tx),
      gone: (elsewhere) => {
        this.leaveMatch();
        if (!elsewhere) void this.fate(saved);
        else this.notice('Opened in another window', 'Your fighter is being played there.', ['Play here instead', () => void this.resume(saved)]);
      },
      giveUp: () => this.lobby(),
    });
    this.leaveMatch();
    this.match = match;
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
    sound.music('menu');
    this.match?.close();
    this.match = null;
  }

  private finish(m: EndMessage, fighter: Fighter) {
    document.body.classList.remove('fighting');
    sound.play(JINGLES[m.reason]);
    sound.music('menu');
    remember('seat', null);
    const stake = this.stakes.find((s) => s.character === m.character);
    if (stake && m.paid === '0') this.keepStake({ ...stake, lost: true });
    this.result = resultScreen(m, this.config.explorer, { again: () => this.lobby() });
    this.match?.clear();
    this.bar!.canSignOut(true);
    this.show([ENDINGS[m.reason], fighter], this.bar!.root, this.result.root);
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
  private async fate({ seat, cls, look }: SavedSeat) {
    remember('seat', null);
    this.notice('One moment', 'Finding out what happened to your fighter.');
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
        }, { cls, look });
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
      this.theatre.show(...this.place);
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
    this.theatre.show('village');
  }
}
