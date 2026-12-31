import type { LessonId } from '../match/lesson.ts';
import { h, shape } from './dom.ts';
import type { IconId } from './icons.ts';
import { press, slot } from './parts.ts';

export const STEPS: { id: LessonId; icon: IconId; title: string }[] = [
  { id: 'carry', icon: 'coin', title: 'Stake to join battle' },
  { id: 'grow', icon: 'zombie', title: 'Slay monsters, loot gear, get stronger' },
  { id: 'rob', icon: 'daggers', title: 'Kill others and take their XLM' },
  { id: 'leave', icon: 'gate', title: 'Get out alive and keep the XLM you carried' },
];

const key = (name: string) => h('kbd', {}, name);
const MOUSE = 'M3 0h8v1h2v2h1v12h-1v2h-2v1H3v-1H1v-2H0V3h1V1h2zM7 2H3v1H2v5h5zM12 3h-1V2H8v6h4z';
export const keyboard = () => h('div', { class: 'keyboard' },
  h('div', { class: 'hands' },
    h('div', {}, h('span', { class: 'wasd' }, ...['W', 'A', 'S', 'D'].map(key)), 'Walk'),
    h('div', {}, h('span', { class: 'mouse' }, shape('14 18', MOUSE), h('i')), 'Aim, attack')),
  h('ul', {}, ...([[['Q', 'E', 'R'], 'Skills'], [['Space'], 'Ultimate'], [['F'], 'Pick up'], [['C'], 'Potion'], [['Tab'], 'Stats']] as const)
    .map(([keys, what]) => h('li', {}, ...keys.map(key), what))));

export function guideScreen(on: { step(id: LessonId): void; done(): void }) {
  const picks = STEPS.map(({ id, icon, title }, i) => h('button', { type: 'button', class: 'pick', onclick: () => {
    show(i);
    on.step(id);
  } }, slot(icon), h('b', {}, title)));
  const show = (i: number) => press(picks, i);
  show(0);
  const root = h('main', { class: 'page stage guide' },
    h('section', { class: 'panel left' }, h('h1', {}, 'How to play'), ...picks),
    h('section', { class: 'action' }, h('button', { type: 'button', class: 'main', onclick: on.done }, 'Choose your class')),
    h('section', { class: 'panel right' }, h('h2', {}, 'Controls'), keyboard()));
  return { root, show: (id: LessonId) => show(STEPS.findIndex((s) => s.id === id)) };
}

export const banners = () => h('div', { class: 'banners' },
  h('section', { class: 'panel' }, h('h2', {}, 'How to play'),
    h('ol', { class: 'path' }, ...STEPS.map(({ icon, title }) => h('li', {}, slot(icon), h('h3', {}, title))))),
  h('section', { class: 'panel' }, h('h2', {}, 'Controls'), keyboard()));
