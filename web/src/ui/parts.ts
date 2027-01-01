import type { Stats } from '@arena/shared';
import { GAME_NAME } from '../app/name.ts';
import logoPicture from './art/logo.png';
import { h, say, shape } from './dom.ts';
import { icon, type IconId } from './icons.ts';

export type Body = Parameters<typeof h>[2][];

export const picture = (id: IconId, kind = '') => h('i', { class: `picture ${kind}`, style: `background-image:${icon(id)}` });
/** A picture in the same frame as the slots of a match. */
export const slot = (id: IconId) => h('span', { class: 'slot' }, picture(id));
export const link = (href: string, text: string) => h('a', { href, target: '_blank', rel: 'noreferrer' }, text);
export const logo = (tag: 'h1' | 'div' = 'div') => h(tag, { class: 'logo' }, h('img', { src: logoPicture, alt: GAME_NAME }));

const STAR = 'M12.003 1.716c-1.37 0-2.7.27-3.948.78A10.18 10.18 0 0 0 2.66 7.901a10.136 10.136 0 0 0-.797 3.954c0 .258.01.516.027.775a1.942 1.942 0 0 1-1.055 1.88L0 14.934v1.902l2.463-1.26.072-.032v.005l.77-.39.758-.385.066-.039 14.807-7.56 1.666-.847 3.392-1.732V2.694L17.792 5.86 3.744 13.025l-.104.055-.017-.115a8.286 8.286 0 0 1-.071-1.105c0-2.255.88-4.377 2.474-5.977a8.462 8.462 0 0 1 2.71-1.82 8.513 8.513 0 0 1 3.2-.654h.067a8.41 8.41 0 0 1 4.09 1.055l1.628-.83.126-.066a10.11 10.11 0 0 0-5.845-1.853zM24 7.143 5.047 16.808l-1.666.847L0 19.382v1.902l3.282-1.671 2.91-1.485 14.058-7.153.105-.055.016.115c.05.369.072.743.072 1.11 0 2.255-.88 4.383-2.475 5.978a8.461 8.461 0 0 1-2.71 1.82 8.305 8.305 0 0 1-3.2.654h-.06c-1.441 0-2.86-.369-4.102-1.061l-.066.033-1.683.857c.594.418 1.232.776 1.903 1.062a10.11 10.11 0 0 0 3.947.797 10.09 10.09 0 0 0 7.17-2.975 10.136 10.136 0 0 0 2.969-7.18c0-.259-.005-.523-.027-.781a1.942 1.942 0 0 1 1.055-1.88L24 9.044z';
/** Stands wherever there is an amount of money, so nobody takes it for real. */
export const testnet = () => h('span', { class: 'net' }, shape('24 24', STAR), 'Stellar Testnet');

const ARROW = 'M0 0h2v1h1v1h1v1h1v1h1v2H5v1H4v1H3v1H2v1H0V8h1V7h1V6h1V4H2V3H1V2H0z';
export const arrow = (kind = '') => shape('6 10', ARROW, kind);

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

export function loadingBar(name: string) {
  const fill = h('i');
  const root = h('div', { class: 'loading', role: 'progressbar', 'aria-label': name, hidden: true }, fill);
  return {
    root,
    to(part: number, seconds: number) {
      root.hidden = false;
      fill.getBoundingClientRect();
      fill.style.transitionDuration = `${seconds}s`;
      fill.style.transform = `translateX(${(part - 1) * 100}%)`;
    },
    stop() {
      root.hidden = true;
      fill.removeAttribute('style');
    },
  };
}
export type LoadingBar = ReturnType<typeof loadingBar>;

/** `leave` also runs when Escape closes the window. Returns the way to close it. */
export function popup(leave: () => void, title: string, ...body: Body) {
  const root = h('dialog', { class: 'panel popup', oncancel: leave, onclose: () => root.remove() }, h('h1', {}, title), ...body);
  document.body.append(root);
  root.showModal();
  return () => root.close();
}

/** One of several choices that stand next to each other. */
export const option = (name: string, content: Node | string, choose: () => void) =>
  h('button', { type: 'button', class: 'option', 'aria-label': name, title: name, onclick: choose }, content);
export const press = (buttons: HTMLElement[], chosen: number) => buttons.forEach((b, i) => b.setAttribute('aria-pressed', String(i === chosen)));

export const group = (name: string, content: Node, now?: HTMLElement) =>
  h('div', { class: 'group', role: 'group', 'aria-label': name }, h('p', {}, h('span', {}, name), now), content);

const round = (v: number, digits = 0) => String(+v.toFixed(digits));
/** The seven numbers of a fighter, in pairs: what it deals, what it takes, what it ignores, and how fast. */
export const statRows = (s: Stats): [string, string][] => [
  ['Physical damage', round(s.physical, 1)], ['Magic damage', round(s.magic, 1)], ['Armor', round(s.armor)], ['Magic resistance', round(s.resist)],
  ['Armor pierce', round(s.armorPierce)], ['Resistance pierce', round(s.resistPierce)], ['Attack speed', `${round(s.speed, 2)}/s`],
];
export const facts = (rows: [string, string][]) => h('dl', { class: 'facts' }, ...rows.map(([name, value]) => h('div', {}, h('dt', {}, name), h('dd', {}, value))));

const KEYS: [string[], string][] = [
  [['WASD'], 'walk'], [['Mouse'], 'aim'], [['Left button'], 'attack'], [['Q'], 'class skill'], [['E', 'R'], 'found skills'], [['Space'], 'ultimate'],
  [['F'], 'pick up'], [['C'], 'drink a potion'], [['Tab'], 'your stats'], [['Wheel'], 'zoom'], [['M'], 'sound'],
];
export const controls = () => h('ul', { class: 'controls', 'aria-label': 'Controls' },
  ...KEYS.map(([keys, what]) => h('li', {}, ...keys.map((key) => h('kbd', {}, key)), what)));
