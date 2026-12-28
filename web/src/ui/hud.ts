import { ITEMS, RULES, SKILLS, SLOTS, type LootRef, type Notice, type RefuseReason, type SelfView, type Snapshot } from '@arena/shared';
import { SLOT_KEYS } from '../match/controls.ts';
import type { Quality } from '../scene/stage.ts';
import { colorOf } from '../scene/treasure.ts';
import { css, h, say } from './dom.ts';
import { clock, xlm } from './format.ts';
import { icon } from './icons.ts';
import { Minimap } from './minimap.ts';

const REFUSED: Record<RefuseReason, string> = {
  slotsFull: 'You already carry two found skills.',
  ultimateTaken: 'You already have an ultimate.',
  ultimateLevel: `Ultimates need level ${RULES.ultimateLevel}.`,
  duplicate: 'You already have this one.',
  nothingHere: 'Somebody else was faster.',
};
const EMPTY_SKILL = ['', 'Books of skills drop from monsters.', 'Books of skills drop from monsters.', `Ultimates drop from the hardest monsters. Level ${RULES.ultimateLevel} needed.`];

export const nameOf = (ref: LootRef) =>
  ref.kind === 'item' ? ITEMS[ref.id].name : ref.kind === 'money' ? 'Dropped purse' : ref.kind === 'chest' ? 'Chest' : SKILLS[ref.id].name;

function describe(ref: LootRef): string {
  if (ref.kind === 'item') return ITEMS[ref.id].text;
  if (ref.kind === 'money') return 'Everything a fallen player carried.';
  if (ref.kind === 'chest') return 'Gear of a fallen player.';
  return SKILLS[ref.id].text;
}
const kindOf = (ref: LootRef) =>
  ref.kind === 'item' ? { weapon: 'Weapon', armor: 'Armor', charm: 'Charm' }[ITEMS[ref.id].slot] : { skill: 'Skill', ultimate: 'Ultimate', money: 'Money', chest: 'Loot' }[ref.kind];

function noticeText(n: Notice): [string, string] {
  switch (n.n) {
    case 'leaving': return ['Somebody is leaving through the open exit.', 'warn'];
    case 'immortalLost': return ['You attacked a player. Your protection is gone.', 'bad'];
    case 'killed': return [`Kill! You took ${xlm(n.amount)} XLM.`, 'money'];
    case 'picked': return [n.ref.kind === 'money' ? `Picked up ${xlm(n.amount ?? '0')} XLM.` : `Picked up ${nameOf(n.ref)}.`, n.ref.kind === 'money' ? 'money' : 'good'];
    case 'refused': return [REFUSED[n.why], 'bad'];
    case 'exitImmortal': return ['You cannot leave while you are protected.', 'bad'];
  }
}

export interface HudActions {
  quality(): void;
  /** Leave for the lobby although the connection never came back. */
  giveUp(): void;
}

/** Everything a player reads during a match. */
export class Hud {
  readonly root: HTMLElement;
  private readonly map = new Minimap();
  private readonly health = h('b');
  private readonly shield = h('u');
  private readonly healthText = h('span');
  private readonly xp = h('b');
  private readonly xpText = h('span');
  private readonly purse = h('strong');
  private readonly saved = h('small');
  private readonly chips = h('div', { class: 'chips' });
  private readonly chip: Record<'immortal' | 'bonus' | 'shown', HTMLElement>;
  private readonly slots: { root: HTMLElement; wait: HTMLElement }[];
  private readonly gear: HTMLElement[];
  private readonly notices = h('div', { class: 'notices', role: 'status' });
  private readonly prompt = h('div', { class: 'prompt', hidden: true });
  private readonly leave = h('div', { class: 'leave', hidden: true });
  private readonly leaveTime = h('strong');
  private readonly lost = h('div', { class: 'lost', hidden: true });
  private readonly lostText = h('span');
  private readonly leaveFight = h('button', { type: 'button', hidden: true }, 'To the lobby');
  private readonly pain = h('div', { class: 'pain' });
  private readonly aim = h('div', { class: 'aim' }, h('i'), h('i'), h('i'), h('i'));
  private readonly quality = h('button', { type: 'button' });
  private readonly fps = h('span');
  private readonly known: (string | null)[] = [];
  private lostUntil = 0;
  private promptKey = '';

  constructor(actions: HudActions) {
    const chip = (kind: string) => {
      const e = h('div', { class: `chip ${kind}`, hidden: true });
      this.chips.append(e);
      return e;
    };
    this.chip = { immortal: chip('immortal'), bonus: chip('bonus'), shown: chip('shown') };
    this.slots = SLOT_KEYS.map((key, i) => {
      const wait = h('em');
      return { root: h('div', { class: i === 3 ? 'slot big' : 'slot' }, h('i'), wait, h('kbd', {}, key)), wait };
    });
    this.gear = SLOTS.map(() => h('div', { class: 'piece' }, h('i'), h('p')));
    this.quality.addEventListener('click', () => {
      actions.quality();
      this.quality.blur();
    });
    this.leave.append(h('span', {}, 'Leaving in'), this.leaveTime, h('small', {}, 'Stand still. A hit starts it over.'));
    this.leaveFight.addEventListener('click', actions.giveUp);
    this.lost.append(h('strong', { role: 'alert' }, 'Connection lost. Trying again…'), this.lostText, this.leaveFight);
    this.root = h('div', { class: 'hud' },
      this.pain,
      h('div', { class: 'hud-map' }, this.map.root, this.chips),
      h('div', { class: 'hud-top' }, this.leave, this.notices),
      h('div', { class: 'hud-main' },
        this.prompt,
        h('div', { class: 'slots' }, ...this.slots.map((s) => s.root)),
        h('div', { class: 'bar health', role: 'img', 'aria-label': 'Your health' }, this.health, this.shield, this.healthText),
        h('div', { class: 'bar xp' }, this.xp, this.xpText)),
      h('div', { class: 'hud-purse' },
        h('div', { class: 'purse' }, h('i', { style: `background-image:${icon('coin')}` }), this.purse, 'XLM'),
        this.saved, h('small', { class: 'testnet' }, 'Test network')),
      h('div', { class: 'hud-gear' }, ...this.gear),
      h('div', { class: 'hud-tools' }, this.quality, this.fps),
      this.lost, this.aim);
  }

  update(view: Snapshot) {
    const { me } = view;
    this.healthOf(me);
    say(this.purse, xlm(me.money));
    this.skillsOf(me);
    this.gearOf(me);
    this.setChip('immortal', me.immortalFor > 0, `Protected ${clock(me.immortalFor)}`);
    this.setChip('bonus', me.bonusFor > 0, `+${RULES.bonusXp * 100}% XP ${clock(me.bonusFor)}`);
    this.setChip('shown', view.shown?.me === true, 'You carry the most. Everybody sees you.');
    this.leave.hidden = me.leaving < 0;
    if (me.leaving >= 0) say(this.leaveTime, String(Math.ceil(RULES.extractSeconds - me.leaving)));
    for (const n of view.notices) this.notice(...noticeText(n));
  }

  private healthOf(me: SelfView) {
    css(this.health, 'width', `${(me.health / me.maxHealth) * 100}%`);
    css(this.shield, 'width', `${Math.min(1, me.shield / me.maxHealth) * 100}%`);
    say(this.healthText, me.shield ? `${me.health} / ${me.maxHealth}  +${me.shield}` : `${me.health} / ${me.maxHealth}`);
    const top = me.level >= RULES.maxLevel;
    css(this.xp, 'width', `${top ? 100 : (me.xp / me.xpNext) * 100}%`);
    say(this.xpText, top ? `Level ${me.level}, the highest` : `Level ${me.level}   ${me.xp} / ${me.xpNext} XP`);
    this.pain.classList.toggle('low', me.health < me.maxHealth * 0.3);
  }

  private skillsOf(me: SelfView) {
    this.slots.forEach(({ root, wait }, i) => {
      const id = me.skills[i];
      if (this.known[i] !== id) {
        this.known[i] = id;
        root.classList.toggle('empty', !id);
        root.title = id ? `${SKILLS[id].name}. ${SKILLS[id].text}` : EMPTY_SKILL[i];
        (root.firstElementChild as HTMLElement).style.backgroundImage = id ? icon(id) : '';
      }
      const left = me.cooldowns[i];
      css(root, '--wait', id && me.full[i] ? String(Math.min(1, left / me.full[i])) : '0');
      say(wait, id && left > 0 ? (left < 1 ? left.toFixed(1) : String(Math.ceil(left))) : '');
    });
  }

  private gearOf(me: SelfView) {
    this.gear.forEach((e, i) => {
      const id = me.worn[i];
      if (e.dataset.item === String(id)) return;
      e.dataset.item = String(id);
      e.classList.toggle('empty', !id);
      const [picture, text] = e.children as unknown as [HTMLElement, HTMLElement];
      picture.style.backgroundImage = id ? icon(id) : '';
      text.replaceChildren(h('strong', {}, id ? ITEMS[id].name : `No ${SLOTS[i]}`), id ? h('small', {}, ITEMS[id].text) : '');
    });
  }

  private setChip(name: keyof Hud['chip'], on: boolean, text: string) {
    this.chip[name].hidden = !on;
    if (on) say(this.chip[name], text);
  }

  notice(text: string, kind = '') {
    const last = this.notices.lastElementChild;
    if (last?.textContent === text) last.remove();
    const e = h('p', { class: kind }, text);
    this.notices.append(e);
    while (this.notices.children.length > 4) this.notices.firstElementChild!.remove();
    setTimeout(() => e.remove(), 4500);
  }

  /** What `F` would pick up right now. */
  offer(ref: LootRef | null, me: SelfView) {
    const worn = ref?.kind === 'item' ? me.worn[SLOTS.indexOf(ITEMS[ref.id].slot)] : null;
    const key = ref ? `${ref.kind}${'id' in ref ? ref.id : ''}${worn}` : '';
    if (key === this.promptKey) return;
    this.promptKey = key;
    this.prompt.hidden = !ref;
    if (!ref) return;
    this.prompt.replaceChildren(
      h('kbd', {}, 'F'),
      h('div', {},
        h('strong', { style: `color:${colorOf(ref)}` }, nameOf(ref)), h('span', {}, kindOf(ref)),
        h('small', {}, describe(ref), worn ? ` Replaces ${ITEMS[worn].name}.` : '')),
    );
  }

  /** A red edge when hit. */
  hurt() {
    this.pain.classList.remove('now');
    void this.pain.offsetWidth;
    this.pain.classList.add('now');
  }

  /** `until` null means the line is fine again. */
  connection(until: number | null) {
    this.lostUntil = until ?? 0;
    this.lost.hidden = until === null;
  }

  frame(x: number, z: number, facing: number, view: Snapshot, time: number, mouse: { x: number; y: number }, pressed: boolean) {
    this.map.draw(x, z, facing, view.shown, time);
    this.aim.style.transform = `translate(${mouse.x}px,${mouse.y}px) scale(${pressed ? 0.8 : 1})`;
    if (this.lost.hidden) return;
    const left = (this.lostUntil - Date.now()) / 1000;
    this.leaveFight.hidden = left > 0;
    say(this.lostText, left > 0
      ? `Your character is still out there and can be hit. It falls in ${clock(left)}.`
      : 'Your character has been gone for two minutes. If the server itself is down, the contract still holds your money: the lobby shows when you can take it back.');
  }

  wallet(balance: bigint) {
    say(this.saved, `In your wallet: ${xlm(balance)} XLM`);
  }
  setQuality(quality: Quality) {
    say(this.quality, quality === 'high' ? 'Graphics: high' : 'Graphics: low');
  }
  setFps(fps: number, api: string) {
    say(this.fps, `${Math.round(fps)} fps ${api}`);
  }
}
