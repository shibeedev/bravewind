import {
  CLASSES, CLASS_IDS, RULES, SKILLS, type ClassId, type EndMessage, type RoomHistory, type RoomRecord, type RoomSummary, type WaitingMessage,
} from '@arena/shared';
import { GAME_NAME } from '../app/name.ts';
import { isSecondPlayer } from '../app/store.ts';
import { sound } from '../audio/sound.ts';
import type { Quality } from '../scene/stage.ts';
import smallLogo from './art/logo-small.png';
import { css, h, say, shape } from './dom.ts';
import { clock, short, xlm } from './format.ts';
import { banners } from './guide.ts';
import type { IconId } from './icons.ts';
import { type Body, controls, facts, group, link, type LoadingBar, loadingBar, logo, messageLine, type MessageLine, option, picture, popup, press, slot, statRows, testnet } from './parts.ts';
import varialLogo from './varial.svg';

const tail = (code: string) => `#${code.slice(-5)}`;

// ---- windows in front of a page

/** Varial lets nobody but the player change its network, so the way there is shown. */
export function switchNetwork(network: string, leave: () => void) {
  return popup(leave, 'Switch Varial to Test Net',
    h('p', {}, `This game plays with test money, and your Varial is on ${network}. Only you can change that:`),
    h('ol', { class: 'steps' },
      h('li', {}, 'Click ', h('img', { src: varialLogo, alt: 'Varial' }), ' at the top right of the browser. Not there? Look under the puzzle piece.'),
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
    h('div', { class: 'row' },
      h('button', { type: 'button', class: 'main', onclick: on.done }, 'I have it, go on'),
      h('button', { type: 'button', onclick: () => close() }, 'Not now')));
}

export function noPasskeys(on: { varial(): void }) {
  const close = popup(() => {}, 'No passkeys on this address',
    h('p', {}, `Browsers allow fingerprint and face only on safe pages, and ${location.origin} is not one. Varial works here.`),
    h('div', { class: 'row' },
      h('button', { type: 'button', class: 'main', onclick: () => (close(), on.varial()) }, 'Enter with Varial'),
      h('button', { type: 'button', onclick: () => close() }, 'Not now')),
    h('hr'),
    h('h3', {}, 'Allow passkeys for this address'),
    h('ol', { class: 'steps' },
      h('li', {}, 'Open ', h('code', {}, 'chrome://flags/#unsafely-treat-insecure-origin-as-secure')),
      h('li', {}, 'Enter ', h('code', {}, location.origin), ' and choose Enabled.'),
      h('li', {}, 'Relaunch Chrome and come back.')));
}

export function otherAccount(old: string, now: string, on: { change(): void }) {
  const close = popup(() => {}, 'Varial uses another account',
    h('p', {}, `You signed in here with ${short(old)}, but that account is not in Varial any more. It has ${short(now)} now. Nothing was paid.`),
    h('div', { class: 'row' },
      h('button', { type: 'button', class: 'main', onclick: () => (close(), on.change()) }, `Play with ${short(now)}`),
      h('button', { type: 'button', onclick: () => close() }, 'Not now')));
}

/** How to let the browser use the graphics card. Pages may not link to settings, so the address is there to copy. */
export function accelerationSteps() {
  const { userAgent } = navigator;
  const steps = userAgent.includes('Firefox/')
    ? [['Open Settings, General, and go down to Performance.'], ['Untick “Use recommended performance settings” and tick “Use hardware acceleration when available”.']]
    : [['Open ', h('code', {}, `${userAgent.includes('Edg/') ? 'edge' : 'chrome'}://settings/system`)], ['Turn on “Use graphics acceleration when available”.']];
  return h('div', {},
    h('ol', { class: 'steps' }, ...steps.map((step) => h('li', {}, ...step)), h('li', {}, 'Restart the browser and come back.')),
    h('p', { class: 'fine' }, 'Is it on already? Then a new driver for the graphics card may help.'));
}

/** `skip` is called once the player has seen this and goes on without. */
export function slowDrawing(skip: () => void) {
  const close = popup(skip, 'Your graphics card is not used',
    h('p', {}, 'This browser draws the game without it, so the game is slow and looks plain. You can change that:'),
    accelerationSteps(),
    h('button', { type: 'button', class: 'main', onclick: () => (close(), skip()) }, 'Play like this'));
}

function volume(name: string, kind: 'sounds' | 'music') {
  const now = h('b');
  const slider = h('input', {
    type: 'range', min: '0', max: '100', step: '5', value: String(Math.round(sound.levels[kind] * 100)), 'aria-label': name,
    oninput: () => {
      // Whoever moves this wants to hear something.
      sound.set({ [kind]: slider.valueAsNumber / 100, muted: false });
      show();
    },
    // Music is heard anyway.
    onchange: () => kind === 'sounds' && sound.play('pick'),
  });
  const show = () => {
    say(now, slider.value === '0' ? 'Off' : `${slider.value}%`);
    css(slider, '--now', `${slider.value}%`);
  };
  show();
  return h('label', { class: 'volume' }, h('span', {}, name), slider, now);
}

export function settings(quality: Quality, on: { quality(quality: Quality): void }) {
  const levels: [Quality, string][] = [['high', 'High'], ['low', 'Low']];
  const buttons = levels.map(([level, name], i) => option(name, name, () => {
    press(buttons, i);
    on.quality(level);
  }));
  press(buttons, levels.findIndex(([level]) => level === quality));
  const close = popup(() => {}, 'Settings',
    group('Graphics', h('div', { class: 'pair' }, ...buttons)),
    h('p', { class: 'fine' }, 'Low runs smoother on laptops without their own graphics card.'),
    h('hr'),
    group('Sound', h('div', {}, volume('Effects', 'sounds'), volume('Music', 'music'))),
    sound.levels.muted && h('p', { class: 'fine' }, 'You turned all sound off during a fight. Move a slider to turn it on again.'),
    h('hr'),
    group('Controls', controls()),
    h('button', { type: 'button', class: 'main', onclick: () => close() }, 'Done'));
}

// ---- login

const DOWN = 'M0 0h2v1h1v1h1v1h2V2h1V1h1V0h2v2H9v1H8v1H7v1H6v1H4V5H3V4H2V3H1V2H0z';

export function loginScreen(on: Record<'create' | 'signIn' | 'varial', (line: MessageLine) => Promise<void>>) {
  const line = messageLine();
  const busy = (work: (line: MessageLine) => Promise<void>) => async () => {
    for (const b of [enter, known, varial]) b.disabled = true;
    await work(line);
    for (const b of [enter, known, varial]) b.disabled = false;
  };
  const way = (kind: string, art: HTMLElement, title: string, text: string, work: (line: MessageLine) => Promise<void>) =>
    h('button', { type: 'button', class: `main way ${kind}`, onclick: busy(work) }, art, h('span', {}, h('b', {}, title), h('small', {}, text)));
  const varial = way('varial', h('img', { src: varialLogo, alt: '' }), 'Enter with Varial', 'Play with your own Stellar wallet', on.varial);
  const enter = way('passkey', picture('face'), 'Enter with fingerprint or face', 'Makes a Stellar passkey wallet for you', on.create);
  const known = h('button', { type: 'button', class: 'plain', onclick: busy(on.signIn) }, 'I have played here with a passkey before');
  const more = ['Slay monsters to level up and gather loot.', 'Slay another fighter to loot their XLM too.', 'Only the XLM you bring out through the open exit is yours to keep.']
    .map((rule) => h('li', { hidden: true }, rule));
  const word = h('span', {}, 'See more');
  const see = h('button', { type: 'button', class: 'see', 'aria-expanded': 'false', 'aria-controls': 'rules', onclick: () => {
    const open = more[0].hidden;
    for (const rule of more) rule.hidden = !open;
    see.setAttribute('aria-expanded', String(open));
    say(word, open ? 'See less' : 'See more');
  } }, word, shape('10 6', DOWN));
  const root = h('main', { class: 'page login' },
    logo('h1'),
    h('section', { class: 'panel' },
      h('h2', {}, ...['Stake your XLM.', 'Slay rivals to take theirs.', 'Escape the battlefield to keep the money.'].map((part) => h('span', {}, `${part} `))),
      h('div', {}, h('ul', { class: 'rules', id: 'rules' }, h('li', {}, `Every fighter brings ${RULES.stakeXlm} XLM onto the battlefield.`), ...more), see),
      varial,
      h('div', { class: 'keybox' }, enter,
        h('p', { class: 'fine' }, 'Built with ', link('https://github.com/stellar/smart-account-kit', 'Stellar Smart Account Kit'), ' and ',
          link('https://docs.openzeppelin.com/stellar-contracts/accounts/smart-account', 'OpenZeppelin smart accounts'), '.'),
        known),
      line.root,
      h('div', { class: 'foot' }, h('p', { class: 'fine' }, 'Your device or your Varial wallet keeps the key. The game never sees it.'), testnet())));
  return { root, varial };
}

// ---- lobby

const ART: Record<ClassId, { weapon: IconId; passive: IconId }> = {
  warrior: { weapon: 'forgedSteel', passive: 'blood' }, archer: { weapon: 'bow', passive: 'hawk' }, mage: { weapon: 'staff', passive: 'flow' },
  assassin: { weapon: 'daggers', passive: 'back' },
};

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

const trait = (kind: string, icon: IconId, name: string, text: string, key = '') => h('div', { class: 'trait' },
  slot(icon), h('div', {}, h('p', { class: 'fine' }, kind), h('h3', {}, name, key && h('kbd', {}, key)), h('p', {}, text)));

export function lobbyScreen(start: ClassId, on: {
  choose(cls: ClassId): void;
  skin(): void;
  stake(cls: ClassId, line: MessageLine, bar: LoadingBar): Promise<void>;
  /** Set while a paid fighter is still out there: no second stake then. */
  resume?: () => void;
}) {
  const line = messageLine();
  const bar = loadingBar('Staking');
  let now = start;
  const detail = h('section', { class: 'panel right' });
  const classes = CLASS_IDS.map((id) => h('button', { type: 'button', class: 'pick', onclick: () => pick(id) },
    slot(ART[id].weapon), h('span', {}, h('b', {}, CLASSES[id].name), h('small', {}, CLASSES[id].weapon))));
  const pick = (cls: ClassId) => {
    now = cls;
    press(classes, CLASS_IDS.indexOf(cls));
    const c = CLASSES[cls];
    const active = SKILLS[c.active];
    detail.replaceChildren(
      h('header', {}, h('h2', {}, c.name), h('p', {}, h('b', {}, String(c.health)), ' health')),
      trait('Starting weapon', ART[cls].weapon, c.weapon, c.summary),
      facts([...statRows(c.stats), ['Reach', `${c.range} m`]]),
      h('hr'), trait('Passive skill', ART[cls].passive, c.passive.name, c.passive.text),
      h('hr'), trait('Class skill', c.active, active.name, active.text, 'Q'));
    on.choose(cls);
  };
  const skin = h('button', { type: 'button', class: 'pick to-skin', onclick: on.skin }, picture('robe'), 'Skin');
  const offer = `Stake ${RULES.stakeXlm} XLM and enter`;
  const go = on.resume ? h('button', { type: 'button', class: 'main', onclick: on.resume }, 'Return to your fighter') : h('button', {
    type: 'button', class: 'main', onclick: async () => {
      const all = [go, skin, ...classes];
      for (const b of all) b.disabled = true;
      say(go, `Staking ${RULES.stakeXlm} XLM…`);
      await on.stake(now, line, bar);
      bar.stop();
      say(go, offer);
      for (const b of all) b.disabled = false;
    },
  }, offer);
  const held = h('div', { class: 'held' });
  const root = h('main', { class: 'page stage lobby' },
    h('div', { class: 'left' }, h('section', { class: 'panel' }, h('h1', {}, 'Choose class'), ...classes, skin), held),
    h('section', { class: 'action' }, line.root, bar.root, go,
      h('p', { class: 'outlined pitch' }, ...['Stake to join battle.', 'Kill others to grab their stake.', 'Find the gate to get out and keep the money.'].map((part) => h('span', {}, `${part} `))),
      h('p', { class: 'outlined fee' }, `Fee: ${RULES.feeBps / 100}% of the total reward`)),
    detail,
    h('footer', {}, controls()));
  pick(start);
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
  return h('section', { class: 'panel' },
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

/** `portrait`: the face of the own fighter, a moment later. */
export function waitingScreen(portrait: Promise<HTMLElement>, on: { cancel(): void }) {
  const frame = h('div', { class: 'portrait', role: 'img', 'aria-label': 'Your fighter' });
  void portrait.then((face) => frame.append(face), () => {});
  const seat = h('div', { class: 'portrait empty', role: 'img', 'aria-label': 'Empty place' });
  const possibleRivals = CLASS_IDS.map((id) => picture(ART[id].weapon, 'maybe'));
  const since = performance.now();
  const passed = h('strong');
  let found = false;
  const showSearchTime = () => say(passed, found ? 'Rival found' : `Searching ${clock(Math.floor((performance.now() - since) / 1000))}`);
  showSearchTime();
  const news = h('div', { class: 'news', role: 'status' });
  const pair = h('div', { class: 'pair' }, frame, h('span', { class: 'lights' }, ...Array.from({ length: 5 }, () => h('i'))), seat);
  const seats = h('div', { class: 'seats', onanimationiteration: showSearchTime }, pair, h('div', { class: 'finding' }, passed, news));
  const tag = () => h('span', { class: 'net tag' }, 'For this testnet only');
  const cancel = h('button', {
    type: 'button', class: 'danger', onclick: () => {
      cancel.disabled = true;
      say(cancel, 'Giving your stake back…');
      on.cancel();
    },
  }, 'Cancel and take it all back');
  const line = messageLine();
  const second = `${location.origin}${location.pathname}?player=2`;
  const alone = [
    h('p', {}, 'The room starts with at least 2 players.'),
    h('div', { class: 'row' }, h('p', {}, `Nobody in ${RULES.botAfterSeconds} seconds? Then a bot steps in.`), tag()),
  ];
  let ticking: ReturnType<typeof setInterval> | undefined;
  const expectBot = (seconds: number | undefined) => {
    clearInterval(ticking);
    seat.classList.toggle('empty', seconds !== 0);
    news.classList.toggle('hot', seconds !== undefined);
    if (seconds === undefined) {
      seat.replaceChildren(...possibleRivals);
      seats.classList.remove('full');
      found = false;
      showSearchTime();
      return news.replaceChildren(...alone);
    }
    const until = performance.now() + seconds * 1000;
    const number = h('b');
    const title = h('h3');
    const tick = () => {
      const left = Math.ceil((until - performance.now()) / 1000);
      if (left > 0) {
        say(number, String(left));
        return say(title, `A bot joins you in ${left} ${left === 1 ? 'second' : 'seconds'}`);
      }
      clearInterval(ticking);
      seat.classList.remove('empty');
      seat.replaceChildren(picture('bot'));
      seats.classList.add('full');
      found = true;
      showSearchTime();
      say(title, 'The bot is walking in');
    };
    seat.replaceChildren(number);
    news.replaceChildren(h('div', { class: 'row' }, title, tag()), h('p', {}, `It stakes ${RULES.stakeXlm} test XLM like everybody.`));
    tick();
    ticking = setInterval(tick, 200);
  };
  const root = h('main', { class: 'page waiting' },
    h('section', { class: 'panel' },
      h('h1', {}, 'Look for a room'),
      seats, line.root,
      h('div', { class: 'row' }, cancel, h('p', { class: 'fine' }, 'Your stake is safe in the contract.', h('br'), `Cancel to take the full ${RULES.stakeXlm} XLM, no fee.`)),
      ...(isSecondPlayer ? [] : [
        h('hr'),
        h('div', { class: 'demo' }, h('h3', {}, 'For demo: quick match when nobody is out there'),
          h('p', {}, h('button', { type: 'button', class: 'plain', onclick: () => void window.open(second, 'player2', 'width=1100,height=760') }, 'Open a second window'), ' and fight yourself.')),
      ])),
    banners());
  expectBot(undefined);
  let told: number | undefined;
  return {
    root,
    update(m: WaitingMessage) {
      if (m.botIn !== told) expectBot((told = m.botIn));
    },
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
  const proof = h('p', {}, pays ? 'Stellar is recording the payment…' : '');
  const row = (name: string, value: string) => h('div', {}, h('dt', {}, name), h('dd', {}, value));
  const total = h('b', {}, xlm(m.paid));
  const root = h('main', { class: `page result ${pays ? 'good' : 'bad'}` }, h('section', { class: 'panel' },
    h('h1', {}, title), h('p', {}, text),
    h('div', { class: 'total' }, h('p', {}, 'Paid to your wallet'), h('p', {}, total, ' XLM')),
    h('dl', { class: 'sums' },
      row('Carried', `${xlm(m.held)} XLM`),
      m.fee !== '0' && row(`Fee ${RULES.feeBps / 100}%`, `-${xlm(m.fee)} XLM`),
      m.seconds > 0 && row('Survived', clock(m.seconds)),
      m.seconds > 0 && row('Level', String(m.level))),
    proof,
    h('button', { type: 'button', class: 'main', onclick: on.again }, 'Play again'),
    h('p', {}, h('a', { href: `#/rooms/${m.room}` }, 'See transactions on Stellar'))));
  return {
    root,
    /** `amount`: what came back of a dropped purse. */
    settled: (tx: string, amount = m.held) => {
      if (!pays) say(total, xlm(amount));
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
const day = (ms: number) => new Date(ms).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

const page = (title: string, ...body: Body) =>
  h('main', { class: 'page history' }, h('section', { class: 'panel' },
    h('nav', {}, h('a', { href: '#' }, 'Back to the game'), title === 'Rooms' ? null : h('a', { href: '#/rooms' }, 'All rooms')),
    h('h1', {}, title), ...body));
/** `n` marks columns of numbers. */
const table = (kind: string, columns: [name: string, n?: 'n'][], rows: { kind?: string; cells: (Node | string)[] }[]) => h('div', { class: 'table' }, h('table', { class: kind },
  h('thead', {}, h('tr', {}, ...columns.map(([name, n]) => h('th', { class: n }, name)))),
  h('tbody', {}, ...rows.map((r) => h('tr', { class: r.kind }, ...r.cells.map((cell, i) => h('td', { class: columns[i][1] }, cell)))))));

export const roomsScreen = (rooms: RoomSummary[]) => page('Rooms',
  rooms.length === 0 ? h('p', {}, 'Nobody has staked yet.')
    : table('rooms', [['Room'], ['Opened'], ['Fighters', 'n'], ['Staked', 'n'], ['State', 'n']], rooms.map((r) => ({
      kind: r.closed ? '' : 'running',
      cells: [h('a', { href: `#/rooms/${r.room}` }, tail(r.room)), day(r.openedAt), String(r.characters), `${xlm(r.staked)} XLM`, r.closed ? 'Closed' : 'Running'],
    }))));

export const roomScreen = (room: RoomHistory, explorer: string, contractId: string) => page(`Room ${tail(room.room)}`,
  h('p', {}, `Opened ${day(room.openedAt)}. ${room.characters} fighters staked ${xlm(room.staked)} XLM. `, link(`${explorer}/contract/${contractId}`, `Contract ${short(contractId)}`)),
  room.closed ? null : h('p', { class: 'message' }, 'This room is still running. Its history opens when the last fighter is gone, so nobody can look up who carries what.'),
  room.closed && table('events', [['Time'], ['What happened'], ['Amount', 'n'], ['Fee', 'n'], ['Proof', 'n']], room.records.map((r) => ({
    kind: r.kind,
    cells: [new Date(r.at).toLocaleTimeString('en-US'), EVENTS[r.kind](r), `${xlm(r.amount)} XLM`, r.fee === '0' ? '' : `${xlm(r.fee)} XLM`,
      r.tx ? link(`${explorer}/tx/${r.tx}`, 'Stellar') : ''],
  }))));

export const noticeScreen = (title: string, text: string, ...buttons: [string, () => void][]) => h('main', { class: 'page notice' },
  logo(),
  h('section', { class: 'panel' }, h('h1', {}, title), h('p', {}, text), ...buttons.map(([name, act], i) => h('button', { type: 'button', class: i ? '' : 'main', onclick: act }, name))));

// ---- the bar on top

export function topBar(explorer: string, address: string, on: { signOut(): void; settings(): void }) {
  const amount = h('b', {}, '…');
  const signOut = h('button', { type: 'button', class: 'plain', onclick: on.signOut }, 'Sign out');
  const rooms = h('a', { href: '#/rooms' }, 'Rooms');
  const gear = h('button', { type: 'button', class: 'tool', 'aria-label': 'Settings', title: 'Settings', onclick: on.settings }, picture('gear'));
  return {
    root: h('header', { class: 'top' },
      h('img', { class: 'mark', src: smallLogo, alt: GAME_NAME }),
      h('p', { class: 'sum' }, picture('coin'), amount, 'XLM'),
      testnet(),
      isSecondPlayer && h('span', {}, 'Second player'),
      h('nav', {}, link(`${explorer}/${address.startsWith('C') ? 'contract' : 'account'}/${address}`, short(address)), rooms, gear, signOut)),
    balance: (stroops: bigint) => say(amount, xlm(stroops)),
    /** Not while a fighter is out there: its money belongs to this wallet. */
    canSignOut: (yes: boolean) => (signOut.hidden = !yes),
    /** A wallet without a fighter has nothing to look at yet. */
    ready: (yes: boolean) => (rooms.hidden = gear.hidden = !yes),
  };
}
