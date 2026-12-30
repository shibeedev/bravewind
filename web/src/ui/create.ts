import { BROWS, EYE_COLORS, EYE_SHAPES, GENDERS, HAIR_COLORS, HAIR_STYLES, NAME_LENGTH, OUTFITS, SKINS, cleanName, type Look } from '@arena/shared';
import { h, say } from './dom.ts';
import { arrow, group, messageLine, option, picture, press, type MessageLine } from './parts.ts';

/** Who somebody plays. */
export interface Persona {
  name: string;
  look: Look;
}
type Part = Exclude<keyof Look, 'gender'>;

/** One thing at a time, with an arrow to each side. The ends of the list meet. */
function stepper(name: string, part: Part, names: (look: Look) => readonly string[], turn: (change: Partial<Look>) => void) {
  const now = h('b', { 'aria-live': 'polite' });
  let look: Look;
  const go = (way: number) => () => {
    const { length } = names(look);
    turn({ [part]: (look[part] + way + length) % length });
  };
  const button = (what: string, way: number) => h('button', { type: 'button', class: 'option', 'aria-label': `${what} ${name.toLowerCase()}`, onclick: go(way) }, arrow(way < 0 ? 'back' : ''));
  return {
    root: group(name, h('div', { class: 'stepper' }, button('Previous', -1), now, button('Next', 1))),
    show(next: Look) {
      look = next;
      say(now, names(look)[look[part]]);
    },
  };
}

/** Colours to click on. */
function swatches(name: string, part: Part, colors: typeof HAIR_COLORS, turn: (change: Partial<Look>) => void) {
  const now = h('b');
  const buttons = colors.map(([color, rgb], i) => option(color, h('i', { style: `background:rgb(${rgb.join()})` }), () => turn({ [part]: i })));
  return {
    root: group(name, h('div', { class: 'swatches' }, ...buttons), now),
    show(look: Look) {
      say(now, colors[look[part]][0]);
      press(buttons, look[part]);
    },
  };
}

/** What the faucet button has to say about an amount. `had`: the wallet came with enough money. */
const FAUCET = {
  dry: (xlm: string) => `Get ${xlm} XLM`,
  filling: () => 'Filling your wallet…',
  filled: (xlm: string) => `${xlm} XLM received`,
  had: (xlm: string) => `You have ${xlm} XLM`,
};

/** The first thing with a new wallet: a name, a look, clothes and test money. */
export function createScreen(start: Persona, on: {
  change(now: Persona): void;
  /** Takes test money from the faucet of the test network. */
  fill(line: MessageLine): void;
  start(now: Persona): void;
}) {
  let look = start.look;
  let money = false;
  const line = messageLine();
  const name = h('input', {
    class: 'field', id: 'name', type: 'text', autocomplete: 'off', spellcheck: 'false', maxlength: String(NAME_LENGTH), oninput: () => update(),
  });
  name.value = start.name;
  const turn = (change: Partial<Look>) => {
    // Both have their own hair styles.
    look = { ...look, ...change, ...(change.gender && change.gender !== look.gender ? { hair: 0 } : {}) };
    update();
  };
  const genders = GENDERS.map((gender) => option(gender === 'male' ? 'Man' : 'Woman', gender === 'male' ? 'Man' : 'Woman', () => turn({ gender })));
  const [outfit, ...body] = [
    stepper('Starting outfit', 'outfit', () => OUTFITS, turn),
    stepper('Hair', 'hair', ({ gender }) => HAIR_STYLES[gender], turn),
    swatches('Hair color', 'hairColor', HAIR_COLORS, turn),
    stepper('Eyes', 'eyes', () => EYE_SHAPES, turn),
    swatches('Eye color', 'eyeColor', EYE_COLORS, turn),
    stepper('Eyebrows', 'brows', () => BROWS, turn),
    stepper('Skin color', 'skin', () => SKINS.map(([skin]) => skin), turn),
  ];
  const faucet = h('button', { type: 'button', class: 'main', onclick: () => on.fill(line) });
  const hint = h('p', { class: 'outlined' });
  const now = (): Persona => ({ name: cleanName(name.value), look });
  const go = h('button', { type: 'button', class: 'main', onclick: () => on.start(now()) }, 'Start');
  const update = () => {
    const named = now().name !== '';
    press(genders, GENDERS.indexOf(look.gender));
    for (const part of [outfit, ...body]) part.show(look);
    go.disabled = !named || !money;
    say(hint, !named ? 'Give your fighter a name first.' : money ? 'You can change your outfit later under Skin.' : 'Take your XLM from the faucet first.');
    on.change(now());
  };
  update();
  const root = h('main', { class: 'page stage create' },
    h('section', { class: 'panel left' },
      h('h1', {}, 'Create your fighter'),
      h('div', { class: 'group' }, h('label', { for: 'name' }, 'Name'), name),
      group('Gender', h('div', { class: 'pair' }, ...genders)),
      outfit.root,
      h('hr'),
      h('div', { class: 'faucet' }, picture('faucet'),
        h('div', {}, h('span', { class: 'only' }, 'For testnet only'), h('p', {}, 'Your XLM comes from the Stellar Testnet faucet. You can take it once.'))),
      faucet, line.root),
    h('section', { class: 'panel right' }, ...body.map((part) => part.root)),
    h('section', { class: 'action' }, hint, go));
  return {
    root,
    faucet(state: keyof typeof FAUCET, xlm = '') {
      money = state === 'filled' || state === 'had';
      faucet.disabled = state !== 'dry';
      faucet.classList.toggle('done', money);
      say(faucet, FAUCET[state](xlm));
      update();
    },
  };
}

/** Another outfit for the fighter one already has. */
export function skinScreen(start: Look, on: { change(look: Look): void; back(): void }) {
  const picks = OUTFITS.map((name, outfit) => h('button', { type: 'button', class: 'pick', onclick: () => wear(outfit) }, h('span', {}, h('b', {}, name), h('small', {}, 'Wearing'))));
  const wear = (outfit: number) => {
    press(picks, outfit);
    on.change({ ...start, outfit });
  };
  press(picks, start.outfit);
  return h('main', { class: 'page stage skin' },
    h('section', { class: 'panel left' }, h('h1', {}, 'Skin'), ...picks),
    h('section', { class: 'action' }, h('button', { type: 'button', class: 'main', onclick: on.back }, 'Back to the lobby')));
}
