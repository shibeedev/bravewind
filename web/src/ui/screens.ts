import {
  CLASSES, CLASS_IDS, LOOKS, RULES, SKILLS, type ClassId, type EndMessage, type Look, type RoomHistory, type RoomRecord, type RoomSummary, type WaitingMessage,
} from '@arena/shared';
import { GAME_NAME } from '../app/name.ts';
import { isSecondPlayer } from '../app/store.ts';
import { h, say } from './dom.ts';
import { clock, short, xlm } from './format.ts';
import { icon } from './icons.ts';
import varialLogo from './varial.svg';

const picture = (id: Parameters<typeof icon>[0]) => h('i', { class: 'picture', style: `background-image:${icon(id)}` });
const link = (href: string, text: string) => h('a', { href, target: '_blank', rel: 'noreferrer' }, text);
const tail = (code: string) => `#${code.slice(-5)}`;

export const TESTNET = 'Test network';

/** A line that tells what is going on or what went wrong. */
export function messageLine() {
  const root = h('p', { class: 'message', role: 'status' });
  return {
    root,
    tell(text: string, bad = false) {
      say(root, text);
      root.classList.toggle('bad', bad);
    },
  };
}
export type MessageLine = ReturnType<typeof messageLine>;

// ---- windows in front of a page

/** `leave` also runs when Escape closes the window. Returns the way to close it. */
function popup(leave: () => void, title: string, ...body: Parameters<typeof h>[2][]) {
  const root = h('dialog', { class: 'panel popup', oncancel: leave, onclose: () => root.remove() }, h('h1', {}, title), ...body);
  document.body.append(root);
  root.showModal();
  return () => root.close();
}

/** Varial lets nobody but the player change its network, so the way there is shown. */
export function switchNetwork(network: string, leave: () => void) {
  return popup(leave, 'Switch Varial to Test Net',
    h('p', {}, `This game plays with test money, and your Varial is on ${network}. Only you can change that:`),
    h('ol', { class: 'steps' },
      h('li', {}, 'Click ', h('img', { class: 'logo', src: varialLogo, alt: 'Varial' }), ' at the top right of the browser. Not there? Look under the puzzle piece.'),
      h('li', {}, 'Click your account name, then the gear, then ', h('strong', {}, 'Network'), '.'),
      h('li', {}, 'Under Current Network choose ', h('strong', {}, 'Test Net'), '.')),
    h('p', { class: 'message', role: 'status' }, 'Waiting for Varial. The game goes on by itself.'),
    h('button', { type: 'button', onclick: leave }, 'Not now'));
}

export function installVarial(page: string, on: { done(): void }) {
  const close = popup(() => {}, 'Get Varial first',
    h('p', {}, 'It is not in this browser yet. ', link(page, 'Its page'), ' is open in another tab.'),
    h('ol', { class: 'steps' },
      h('li', {}, 'Add it to your browser and make a wallet in it.'),
      h('li', {}, 'Come back here and go on.')),
    h('button', { type: 'button', class: 'main', onclick: on.done }, 'I have it, go on'),
    h('button', { type: 'button', onclick: () => close() }, 'Not now'));
}

export function noPasskeys(on: { varial(): void }) {
  const close = popup(() => {}, 'No passkeys on this address',
    h('p', {}, `Browsers allow fingerprint and face only on safe pages, and ${location.origin} is not one. Varial works here.`),
    h('button', { type: 'button', class: 'main', onclick: () => (close(), on.varial()) }, 'Enter with Varial'),
    h('details', {}, h('summary', {}, 'Allow passkeys for this address'),
      h('ol', { class: 'steps' },
        h('li', {}, 'Open ', h('code', {}, 'chrome://flags/#unsafely-treat-insecure-origin-as-secure')),
        h('li', {}, 'Enter ', h('code', {}, location.origin), ' and choose Enabled.'),
        h('li', {}, 'Relaunch Chrome and come back.'))),
    h('button', { type: 'button', onclick: () => close() }, 'Not now'));
}

export function otherAccount(old: string, now: string, on: { change(): void }) {
  const close = popup(() => {}, 'Varial uses another account',
    h('p', {}, `You signed in here with ${short(old)}, but that account is not in Varial any more. It has ${short(now)} now. Nothing was paid.`),
    h('button', { type: 'button', class: 'main', onclick: () => (close(), on.change()) }, `Play with ${short(now)}`),
    h('button', { type: 'button', onclick: () => close() }, 'Not now'));
}

// ---- login

export function loginScreen(on: Record<'create' | 'signIn' | 'varial', (line: MessageLine) => Promise<void>>) {
  const line = messageLine();
  const busy = (work: (line: MessageLine) => Promise<void>) => async () => {
    for (const b of [enter, known, varial]) b.disabled = true;
    await work(line);
    for (const b of [enter, known, varial]) b.disabled = false;
  };
  const way = (kind: string, art: HTMLElement, title: string, text: string, work: (line: MessageLine) => Promise<void>) =>
    h('button', { type: 'button', class: `main way ${kind}`, onclick: busy(work) }, art, h('span', {}, title, h('small', {}, text)));
  const varial = way('varial', h('img', { class: 'logo', src: varialLogo, alt: '' }), 'Enter with Varial', 'Play with your own Stellar wallet', on.varial);
  const enter = way('passkey', picture('face'), 'Enter with fingerprint or face', 'Makes a Stellar passkey wallet for you', on.create);
  const known = h('button', { type: 'button', class: 'plain', onclick: busy(on.signIn) }, 'I have played here with a passkey before');
  const root = h('section', { class: 'panel login' },
    h('h1', {}, GAME_NAME),
    h('p', { class: 'lead' }, 'Stake. Fight. Find the way out.'),
    h('p', {}, `Every fighter brings ${RULES.stakeXlm} XLM into the village. Kill somebody and you carry theirs too. Only what you carry through the open exit is yours.`),
    varial, enter,
    h('p', { class: 'fine' }, 'Passkey wallet built with ', link('https://github.com/stellar/smart-account-kit', 'Stellar Smart Account Kit'), ' and ',
      link('https://docs.openzeppelin.com/stellar-contracts/accounts/smart-account', 'OpenZeppelin smart accounts'), '. Both ways come with test money.'),
    known, line.root,
    h('p', { class: 'fine' }, `Your device or your Varial wallet keeps the key. The game never sees it. ${TESTNET}`));
  return { root, varial };
}

// ---- lobby

const WEAPONS = { warrior: 'forgedSteel', archer: 'bow', mage: 'staff' } as const;

export interface LobbyChoice {
  cls: ClassId;
  look: Look;
}
export interface HeldStake {
  character: string;
  balance: bigint;
  /** On the ground of the room: whoever finds it owns it. */
  loose: boolean;
  /** The wallet refused the payment. */
  owed: boolean;
  /** When the owner may take it back alone, in milliseconds. */
  freeAt: number;
  /** When that holds even while the server goes on reporting. */
  sureAt: number;
}

export function lobbyScreen(choice: LobbyChoice, on: {
  choose(choice: LobbyChoice): void;
  stake(choice: LobbyChoice, line: MessageLine): Promise<void>;
  /** Set while a paid fighter is still out there: no second stake then. */
  resume?: () => void;
}) {
  const line = messageLine();
  const now = { ...choice };
  const detail = h('div', { class: 'detail' });
  const classes = CLASS_IDS.map((id) => {
    const c = CLASSES[id];
    return h('button', { type: 'button', class: 'class', 'data-id': id, onclick: () => pick({ cls: id }) },
      picture(WEAPONS[id]), h('strong', {}, c.name), h('small', {}, c.weapon));
  });
  const looks = LOOKS.map((id) => h('button', { type: 'button', class: 'look', 'data-id': id, onclick: () => pick({ look: id }) }, id === 'male' ? 'Man' : 'Woman'));
  const pick = (change: Partial<LobbyChoice>) => {
    Object.assign(now, change);
    for (const b of classes) b.setAttribute('aria-pressed', String(b.dataset.id === now.cls));
    for (const b of looks) b.setAttribute('aria-pressed', String(b.dataset.id === now.look));
    const c = CLASSES[now.cls];
    const active = SKILLS[c.active];
    detail.replaceChildren(
      h('p', {}, c.summary),
      h('dl', {},
        h('div', {}, h('dt', {}, 'Health'), h('dd', {}, String(c.health))),
        h('div', {}, h('dt', {}, 'Damage'), h('dd', {}, String(c.damage))),
        h('div', {}, h('dt', {}, 'Pace'), h('dd', {}, `${c.pace} s`)),
        h('div', {}, h('dt', {}, 'Reach'), h('dd', {}, `${c.range} m`))),
      h('p', {}, h('strong', {}, c.passive.name), ` ${c.passive.text}`),
      h('p', {}, h('strong', {}, active.name), h('kbd', {}, 'Q'), ` ${active.text}`));
    on.choose({ ...now });
  };
  const go = on.resume ? h('button', { type: 'button', class: 'main', onclick: on.resume }, 'Return to your fighter') : h('button', {
    type: 'button', class: 'main', onclick: async () => {
      const all = [go, ...classes, ...looks];
      for (const b of all) b.disabled = true;
      await on.stake({ ...now }, line);
      for (const b of all) b.disabled = false;
    },
  }, `Stake ${RULES.stakeXlm} XLM and enter`);
  const held = h('div', { class: 'held' });
  const root = h('section', { class: 'panel lobby' },
    h('h1', {}, GAME_NAME),
    held,
    h('h2', {}, 'Choose your fighter'),
    h('div', { class: 'classes' }, ...classes),
    h('div', { class: 'looks' }, ...looks),
    detail, go, line.root,
    h('p', { class: 'fine' }, `Leaving through an exit pays out what you carry, less ${RULES.feeBps / 100}%. If you die you lose it all. You confirm once, now, and never during the fight. ${TESTNET}`),
    h('details', {}, h('summary', {}, 'Controls'),
      h('ul', { class: 'controls' },
        ...[['WASD', 'walk'], ['Mouse', 'aim'], ['Left button', 'attack'], ['Q', 'class skill'], ['E R', 'found skills'], ['Space', 'ultimate'], ['F', 'pick up'], ['C', 'drink a potion'], ['Wheel', 'zoom']]
          .map(([key, what]) => h('li', {}, h('kbd', {}, key), what)))));
  pick({});
  return { root, line, held };
}

/** Money of earlier fights the contract still holds. `reclaim` tells whether it worked. */
export function heldNote(s: HeldStake, away: boolean, reclaim: (line: MessageLine) => Promise<boolean>) {
  const line = messageLine();
  const free = Date.now() >= s.freeAt;
  const time = (ms: number) => new Date(ms).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  const button = h('button', {
    type: 'button', onclick: async () => {
      button.disabled = true;
      if (await reclaim(line)) button.remove();
      else button.disabled = false;
    },
  }, `Take back ${xlm(s.balance)} XLM`);
  return h('div', { class: 'note' },
    h('p', {}, s.owed
      ? `Your wallet did not take ${xlm(s.balance)} XLM from your fighter ${tail(s.character)}. The contract keeps it for you.`
      : s.loose ? `Your fighter ${tail(s.character)} dropped ${xlm(s.balance)} XLM. If nobody picks it up, you get it back when the room closes, or ${RULES.staySeconds / 60} minutes after your stake, less the ${RULES.feeBps / 100}% fee.`
      : `The contract still holds ${xlm(s.balance)} XLM for your fighter ${tail(s.character)}.`),
    free ? button : away
      ? h('p', {}, `If the match server stays silent you can take it back yourself at ${time(s.freeAt)}, without a fee.`)
      : !s.loose && h('p', {}, `The match server is paying it out. This can take a few minutes.${s.sureAt < Infinity ? ` If it does not, you can take it back yourself at ${time(s.sureAt)}.` : ''}`),
    line.root);
}

// ---- waiting

export function waitingScreen(on: { cancel(): void }) {
  const count = h('strong', { class: 'count' });
  const cancel = h('button', {
    type: 'button', onclick: () => {
      cancel.disabled = true;
      say(cancel, 'Giving your stake back…');
      on.cancel();
    },
  }, 'Cancel and take the stake back');
  const line = messageLine();
  const second = `${location.origin}${location.pathname}?player=2`;
  const root = h('section', { class: 'panel waiting' },
    h('h1', {}, 'Waiting for a rival'),
    count,
    h('p', {}, 'The fight starts as soon as a second player has staked. Your stake is safe in the contract.'),
    isSecondPlayer ? null : h('div', { class: 'note' },
      h('p', {}, h('strong', {}, 'Alone? Fight yourself.'), ' Open a second window. It gets its own wallet, with test money already in it.'),
      h('button', { type: 'button', onclick: () => void window.open(second, 'player2', 'width=1100,height=760') }, 'Open a second window')),
    line.root, cancel,
    h('p', { class: 'fine' }, `Cancelling returns the full ${RULES.stakeXlm} XLM, no fee. ${TESTNET}`));
  return {
    root,
    update: (m: WaitingMessage) => say(count, `${m.players} of ${m.needed} players`),
    /** `until` null means the connection is fine. */
    line: (until: number | null) => line.tell(until === null ? '' : 'Connection lost. Trying again… After two minutes your stake goes back to your wallet.', true),
  };
}

// ---- result

const PURSE = `Anybody can pick it up. If nobody does, it comes back to you when the room closes, or ${RULES.staySeconds / 60} minutes after your stake, less the fee.`;
const TITLES: Record<EndMessage['reason'], [string, string]> = {
  extracted: ['You made it out', 'What you carried is on its way to your wallet.'],
  late: ['Your time is up', `Nobody stays longer than ${RULES.staySeconds / 60} minutes. What you carried is on its way to your wallet, less the fee.`],
  killed: ['You were killed', 'Your killer took everything you carried.'],
  fell: ['You fell', `Your purse lies where you died. ${PURSE}`],
  disconnected: ['Your fighter fell while you were away', `It stood alone for too long and dropped its purse. ${PURSE}`],
  cancelled: ['Stake returned', 'The fight had not started, so everything comes back.'],
  incident: ['Your money is back', 'The server had to end this match early. Everybody gets back what they carried.'],
};

export function resultScreen(m: EndMessage, explorer: string, on: { again(): void }) {
  const [title, text] = TITLES[m.reason];
  const pays = m.paid !== '0';
  const proof = h('p', { class: 'proof' }, pays ? 'Stellar is recording the payment…' : '');
  const row = (name: string, value: string | HTMLElement, kind = '') => h('div', { class: kind }, h('dt', {}, name), h('dd', {}, value));
  const total = h('span', {}, `${xlm(m.paid)} XLM`);
  const root = h('section', { class: `panel result ${pays ? 'good' : 'bad'}` },
    h('h1', {}, title), h('p', {}, text),
    h('dl', { class: 'sums' },
      row('Carried', `${xlm(m.held)} XLM`),
      m.fee !== '0' && row(`Fee ${RULES.feeBps / 100}%`, `-${xlm(m.fee)} XLM`),
      row('Paid to your wallet', total, 'total'),
      m.seconds > 0 && row('Survived', clock(m.seconds)),
      m.seconds > 0 && row('Level', String(m.level))),
    proof,
    h('button', { type: 'button', class: 'main', onclick: on.again }, 'Play again'),
    h('p', {}, h('a', { href: `#/rooms/${m.room}` }, 'See everything that happened to the money in this room')),
    h('p', { class: 'fine' }, TESTNET));
  return {
    root,
    /** `amount`: what came back of a dropped purse. */
    settled: (tx: string, amount = m.held) => {
      if (!pays) say(total, `${xlm(amount)} XLM`);
      proof.replaceChildren(pays ? 'Recorded on Stellar. ' : 'Nobody had picked up your purse, so it came back to you. ', link(`${explorer}/tx/${tx}`, 'See the payment'));
    },
    owed: (tx: string) => proof.replaceChildren('Your wallet did not take the payment. The contract keeps it for you, take it in the lobby. ', link(`${explorer}/tx/${tx}`, 'See the record')),
    slow: () => say(proof, 'Stellar is slow right now. The payment will show up in the history of this room.'),
  };
}

// ---- history

const EVENTS: Record<RoomRecord['kind'], (r: RoomRecord) => string> = {
  stake: (r) => `${tail(r.character)} staked`,
  kill: (r) => `${tail(r.character)} killed ${tail(r.other ?? '')} and took their money`,
  fall: (r) => `${tail(r.character)} fell and dropped the money`,
  pick: (r) => `${tail(r.character)} picked up what ${tail(r.other ?? '')} dropped`,
  extract: (r) => `${tail(r.character)} left through an exit`,
  refund: (r) => `${tail(r.character)} got the money back`,
  return: (r) => `Nobody took what ${tail(r.character)} dropped, so it went back`,
  reclaim: (r) => `${tail(r.character)} took the money back without the server`,
};
const PROOF = 'Stellar proves where the money went.';
const day = (ms: number) => new Date(ms).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

const page = (title: string, ...body: Parameters<typeof h>[2][]) =>
  h('section', { class: 'panel history' },
    h('nav', {}, h('a', { href: '#' }, 'Back to the game'), title === 'Rooms' ? null : h('a', { href: '#/rooms' }, 'All rooms')),
    h('h1', {}, title), ...body, h('p', { class: 'fine' }, `${PROOF} ${TESTNET}`));

export const roomsScreen = (rooms: RoomSummary[]) => page('Rooms',
  rooms.length === 0 ? h('p', {}, 'Nobody has staked yet.') : h('div', { class: 'table' }, h('table', {},
    h('thead', {}, h('tr', {}, ...['Room', 'Opened', 'Fighters', 'Staked', ''].map((t) => h('th', {}, t)))),
    h('tbody', {}, ...rooms.map((r) => h('tr', {},
      h('td', {}, h('a', { href: `#/rooms/${r.room}` }, tail(r.room))), h('td', {}, day(r.openedAt)), h('td', {}, String(r.characters)),
      h('td', {}, `${xlm(r.staked)} XLM`), h('td', {}, r.closed ? 'Closed' : 'Running')))))));

export const roomScreen = (room: RoomHistory, explorer: string, contractId: string) => page(`Room ${tail(room.room)}`,
  h('p', {}, `Opened ${day(room.openedAt)}. ${room.characters} fighters staked ${xlm(room.staked)} XLM. `, link(`${explorer}/contract/${contractId}`, `Contract ${short(contractId)}`)),
  room.closed ? null : h('p', { class: 'message' }, 'This room is still running. Its history opens when the last fighter is gone, so nobody can look up who carries what.'),
  room.closed && h('div', { class: 'table' }, h('table', {},
    h('thead', {}, h('tr', {}, ...['Time', 'What happened', 'Amount', 'Fee', 'Proof'].map((t) => h('th', {}, t)))),
    h('tbody', {}, ...room.records.map((r) => h('tr', { class: r.kind },
      h('td', {}, new Date(r.at).toLocaleTimeString('en-US')), h('td', {}, EVENTS[r.kind](r)), h('td', {}, `${xlm(r.amount)} XLM`),
      h('td', {}, r.fee === '0' ? '' : `${xlm(r.fee)} XLM`), h('td', {}, r.tx ? link(`${explorer}/tx/${r.tx}`, 'Stellar') : '')))))));

export const noticeScreen = (title: string, text: string, ...buttons: [string, () => void][]) => h('section', { class: 'panel' },
  h('h1', {}, title), h('p', {}, text), ...buttons.map(([name, act], i) => h('button', { type: 'button', class: i ? '' : 'main', onclick: act }, name)));

// ---- wallet bar

export function walletBar(explorer: string, address: string, on: { signOut(): void }) {
  const amount = h('strong', {}, '…');
  const signOut = h('button', { type: 'button', class: 'plain', onclick: on.signOut }, 'Sign out');
  return {
    root: h('header', { class: 'wallet' },
      h('div', { class: 'purse' }, picture('coin'), amount, 'XLM'),
      h('span', { class: 'testnet' }, TESTNET),
      isSecondPlayer && h('span', {}, 'Second player'),
      link(`${explorer}/${address.startsWith('C') ? 'contract' : 'account'}/${address}`, short(address)),
      h('a', { href: '#/rooms' }, 'Rooms'),
      signOut),
    balance: (stroops: bigint) => say(amount, xlm(stroops)),
    /** Not while a fighter is out there: its money belongs to this wallet. */
    canSignOut: (yes: boolean) => (signOut.hidden = !yes),
  };
}
