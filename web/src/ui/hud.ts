import {
  FLAG, GUNS, ITEMS, MAP, POTION, RULES, SKILLS, SLOTS, gunOf, thicketAt, upgradesOf, type LootRef, type Notice, type RefuseReason, type SelfView, type SkillId,
  type Snapshot,
} from '@arena/shared';
import { SLOT_KEYS } from '../match/controls.ts';
import type { Quality } from '../scene/stage.ts';
import { colorOf } from '../scene/treasure.ts';
import { css, h, say, shape } from './dom.ts';
import { clock, xlm } from './format.ts';
import { icon } from './icons.ts';
import { Minimap } from './minimap.ts';
import { facts as numbers, picture, statRows } from './parts.ts';

const REFUSED: Record<RefuseReason, string> = {
  slotsFull: 'You already carry two found skills.',
  ultimateTaken: 'You already have an ultimate.',
  ultimateLevel: `Ultimates need level ${RULES.ultimateLevel}.`,
  mastered: 'Yours cannot get any better.',
  noTarget: `Nobody to drain within ${SKILLS.lifeDrain.range} m.`,
  potionsFull: `You can carry ${POTION.most} potions.`,
  fullHealth: 'You are not hurt.',
  nothingHere: 'Somebody else was faster.',
};
/** The four corners of the cursor. */
const CORNERS = 'M0 0h12v4H4v8H0zM26 0h12v12h-4V4h-8zM34 26h4v12H26v-4h8zM0 26h4v8h8v4H0z';
const EMPTY_SKILL = ['', 'Books of skills drop from monsters and lie in houses.', 'Books of skills drop from monsters and lie in houses.', `Ultimates drop from the hardest monsters. Level ${RULES.ultimateLevel} needed.`];

/** Name, kind and use of whatever can lie on the ground. */
function facts(ref: LootRef): [string, string, string] {
  switch (ref.kind) {
    case 'item': {
      const { name, slot, text } = ITEMS[ref.id];
      return [name, { weapon: 'Weapon', armor: 'Armor', charm: 'Charm' }[slot], text];
    }
    case 'potion': return [POTION.name, 'Potion', POTION.text];
    case 'money': return ['Dropped purse', 'Money', 'Everything a fallen player carried.'];
    case 'chest': return ['Chest', 'Loot', 'Gear of a fallen player.'];
    case 'crate': return ['House chest', 'Loot', 'Weapons, books of skills or potions.'];
    default: return [SKILLS[ref.id].name, ref.kind === 'skill' ? 'Skill' : 'Ultimate', SKILLS[ref.id].text];
  }
}
export const nameOf = (ref: LootRef) => facts(ref)[0];

const percent = (share: number) => `${Math.round(share * 100)}%`;
/** What finding a skill once more does for the one already carried, and how often that has happened. */
function upgrade(id: SkillId, times: number): string {
  const { most, gain, sooner } = upgradesOf(id);
  if (times >= most) return REFUSED.mastered;
  const { grows, last } = SKILLS[id];
  const more = { power: `${percent(gain)} stronger`, lasts: `lasts ${percent(gain)} longer`, range: `reaches ${percent(gain)} farther` }[grows];
  return `Yours: ${more}, ${percent(sooner)} shorter cooldown.${times + 1 === most ? ` ${last}` : ''}`;
}

function noticeText(n: Notice): [string, string] {
  switch (n.n) {
    case 'leaving': return ['Somebody is leaving through the open exit.', 'warn'];
    case 'immortalLost': return ['You attacked a player. Your protection is gone.', 'bad'];
    case 'killed': return [`Kill! You took ${xlm(n.amount)} XLM.`, 'money'];
    case 'picked': {
      if (n.ref.kind === 'money') return [`Picked up ${xlm(n.amount ?? '0')} XLM.`, 'money'];
      if (n.ref.kind === 'chest' || n.ref.kind === 'crate') return ['The chest is open.', 'good'];
      return [`Picked up ${nameOf(n.ref)}.`, 'good'];
    }
    case 'upgraded': {
      const { most } = upgradesOf(n.id);
      return [`${SKILLS[n.id].name} upgraded, ${n.times} of ${most}.${n.times === most ? ` ${SKILLS[n.id].last}` : ''}`, 'good'];
    }
    case 'refused': return [REFUSED[n.why], 'bad'];
    case 'lastMinutes': return [`Nobody stays longer than ${RULES.staySeconds / 60} minutes. In ${clock(n.seconds)} you leave with what you carry, less the fee.`, 'warn'];
    case 'exitImmortal': return ['You cannot leave while you are protected.', 'bad'];
  }
}

export interface HudActions {
  quality(): void;
  /** All sound off, or on again. */
  sound(): void;
  /** Leave for the lobby although the connection never came back. */
  giveUp(): void;
}

/** Everything a player reads during a match. */
export class Hud {
  readonly root: HTMLElement;
  private readonly map = new Minimap();
  private readonly people = h('span');
  private readonly health = h('b');
  private readonly shield = h('u');
  private readonly healthText = h('span');
  private readonly xp = h('b');
  private readonly level = h('b');
  private readonly xpText = h('span');
  private readonly purse = h('b');
  private readonly chip = {
    immortal: h('div', { class: 'chip', hidden: true }, picture('stoneShield'), h('span')), bonus: h('div', { class: 'chip', hidden: true }, h('span')),
    shown: h('div', { class: 'chip hot', hidden: true }, h('span')), hidden: h('div', { class: 'chip unseen', hidden: true }, h('span')),
  };
  private readonly slots: { root: HTMLElement; wait: HTMLElement; ups: HTMLElement }[];
  private readonly gear: HTMLElement[];
  private readonly potions = h('strong');
  private readonly potion = h('div', { class: 'slot potion', title: `${POTION.name}. ${POTION.text}` }, picture('potion'), this.potions, h('kbd', {}, 'C'));
  private readonly ammo = h('div', { class: 'ammo', hidden: true }, h('p', {}, h('b'), h('b')), h('i'));
  private readonly notices = h('div', { class: 'notices', role: 'status' });
  private readonly stats = h('section', { class: 'hud-stats', 'aria-label': 'Your stats', hidden: true });
  private readonly prompt = h('section', { class: 'prompt', hidden: true });
  private readonly leave = h('section', { class: 'leave', role: 'status', hidden: true });
  private readonly leaveTime = h('b');
  private readonly leaveSteps = Array.from({ length: RULES.extractSeconds }, () => h('i'));
  private readonly lost = h('div', { class: 'lost', hidden: true });
  private readonly lostText = h('p');
  private readonly leaveFight = h('button', { type: 'button', class: 'main', hidden: true }, 'To the lobby');
  private readonly pain = h('div', { class: 'pain' });
  private readonly aim = h('div', { class: 'aim' }, shape('38 38', CORNERS));
  private readonly quality = h('button', { type: 'button' });
  private readonly sound = h('button', { type: 'button', class: 'speaker', 'aria-label': 'Sound', title: 'Sound (M)' });
  private readonly fps = h('span');
  private readonly known: (string | null)[] = [];
  private lostUntil = 0;
  private promptKey = '';

  constructor(actions: HudActions) {
    this.slots = SLOT_KEYS.map((key, i) => {
      const [wait, ups] = [h('em'), h('span', { class: 'ups', hidden: true })];
      return { root: h('div', { class: i === 3 ? 'slot big' : 'slot' }, h('i', { class: 'picture' }), wait, ups, h('kbd', {}, key)), wait, ups };
    });
    this.gear = SLOTS.map(() => h('div', { class: 'slot piece' }, h('i', { class: 'picture' })));
    this.quality.addEventListener('click', () => {
      actions.quality();
      this.quality.blur();
    });
    this.sound.addEventListener('click', () => {
      actions.sound();
      this.sound.blur();
    });
    this.leave.append(h('p', {}, h('span', {}, 'Leaving in'), this.leaveTime), h('div', { class: 'steps-left' }, ...this.leaveSteps), h('p', {}, 'Stand still. A hit starts it over.'));
    this.leaveFight.addEventListener('click', actions.giveUp);
    this.lost.append(h('section', { class: 'panel' }, h('h1', { role: 'alert' }, 'Connection lost. Trying again…'), this.lostText, this.leaveFight));
    this.root = h('div', { class: 'hud' },
      this.pain,
      h('div', { class: 'hud-tools' }, this.quality, this.sound, this.fps),
      h('div', { class: 'hud-map' }, this.map.root, h('div', { class: 'chip' }, picture('people'), this.people), this.chip.shown, this.chip.hidden),
      h('div', { class: 'hud-top' }, this.leave, this.notices),
      this.prompt, this.stats,
      h('section', { class: 'hud-self', 'aria-label': 'Your fighter' },
        h('div', { class: 'boons' }, this.chip.immortal, this.chip.bonus),
        h('div', { class: 'belongings' }, h('div', { class: 'purse' }, picture('coin'), this.purse, 'XLM'), ...this.gear),
        h('div', { class: 'bar health', role: 'img', 'aria-label': 'Your health' }, this.health, this.shield, this.healthText),
        h('div', { class: 'bar xp' }, this.xp),
        h('p', { class: 'progress' }, this.level, this.xpText)),
      h('section', { class: 'hud-skills', 'aria-label': 'Your skills' }, this.ammo, h('div', { class: 'slots' }, this.potion, ...this.slots.map((s) => s.root))),
      this.lost, this.aim);
  }

  update(view: Snapshot) {
    const { me } = view;
    say(this.people, `${view.people} of ${RULES.roomSize} players`);
    this.healthOf(me);
    say(this.purse, xlm(me.money));
    this.skillsOf(me);
    this.gearOf(me);
    if (!this.stats.hidden) this.stats.replaceChildren(numbers(statRows(me.stats)));
    this.carriedBy(me);
    this.setChip('immortal', me.immortalFor > 0, `Protected ${clock(me.immortalFor)}`);
    this.setChip('bonus', me.bonusFor > 0, `+${RULES.bonusXp * 100}% XP ${clock(me.bonusFor)}`);
    this.setChip('shown', view.shown?.me === true, 'You carry the most. Everybody sees you.');
    this.setChip('hidden', me.hidden, me.flags & FLAG.vanished ? 'Vanished' : thicketAt(MAP, me) ? 'Hidden in the tall grass' : 'Hidden in the house');
    this.leave.hidden = me.leaving < 0;
    if (me.leaving >= 0) {
      say(this.leaveTime, String(Math.ceil(RULES.extractSeconds - me.leaving)));
      this.leaveSteps.forEach((e, i) => e.classList.toggle('done', i + 1 <= me.leaving));
    }
    for (const n of view.notices) this.notice(...noticeText(n));
  }

  private healthOf(me: SelfView) {
    css(this.health, 'width', `${(me.health / me.maxHealth) * 100}%`);
    css(this.shield, 'width', `${Math.min(1, me.shield / me.maxHealth) * 100}%`);
    say(this.healthText, me.shield ? `${me.health} / ${me.maxHealth}  +${me.shield}` : `${me.health} / ${me.maxHealth}`);
    const top = me.level >= RULES.maxLevel;
    css(this.xp, 'width', `${top ? 100 : (me.xp / me.xpNext) * 100}%`);
    say(this.level, `Level ${me.level}`);
    say(this.xpText, top ? 'the highest' : `${me.xp} / ${me.xpNext} XP`);
    this.pain.classList.toggle('low', me.health < me.maxHealth * 0.3);
  }

  private carriedBy(me: SelfView) {
    this.potion.classList.toggle('empty', !me.potions);
    say(this.potions, String(me.potions));
    const gun = gunOf(me.worn);
    this.ammo.hidden = !gun || !me.gun;
    if (!gun || !me.gun) return;
    const { ammo, loading } = me.gun;
    const { magazine, reload } = GUNS[gun];
    const [name, count] = this.ammo.querySelectorAll('b');
    say(name, ITEMS[gun].name);
    say(count, loading ? 'Loading' : `${ammo} / ${magazine}`);
    this.ammo.classList.toggle('loading', loading > 0);
    css(this.ammo, '--full', String(loading ? 1 - loading / reload : ammo / magazine));
    css(this.ammo, '--shots', String(magazine));
  }

  private skillsOf(me: SelfView) {
    this.slots.forEach(({ root, wait, ups }, i) => {
      const id = me.skills[i];
      const times = me.upgrades[i];
      const key = id && `${id} ${times}`;
      if (this.known[i] !== key) {
        this.known[i] = key;
        root.classList.toggle('empty', !id);
        const { most } = upgradesOf(id ?? 'mend');
        root.title = id ? `${SKILLS[id].name}. ${SKILLS[id].text}${times ? ` Upgraded ${times} of ${most}.` : ''}${times === most ? ` ${SKILLS[id].last}` : ''}` : EMPTY_SKILL[i];
        // The skill of the class cannot be found, so it has nothing to count.
        ups.hidden = !id || i === 0;
        ups.replaceChildren(...Array.from({ length: most }, (_, n) => h('i', { class: n < times ? 'done' : undefined })));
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
      e.title = id ? `${ITEMS[id].name}. ${ITEMS[id].text}` : `No ${SLOTS[i]}`;
      (e.firstElementChild as HTMLElement).style.backgroundImage = id ? icon(id) : '';
    });
  }

  private setChip(name: keyof Hud['chip'], on: boolean, text: string) {
    this.chip[name].hidden = !on;
    if (on) say(this.chip[name].lastElementChild as HTMLElement, text);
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
    const mine = ref && (ref.kind === 'skill' || ref.kind === 'ultimate') ? me.skills.indexOf(ref.id) : -1;
    const key = ref ? `${ref.kind}${'id' in ref ? ref.id : ''}${worn}${mine < 0 ? '' : me.upgrades[mine]}` : '';
    if (key === this.promptKey) return;
    this.promptKey = key;
    this.prompt.hidden = !ref;
    if (!ref) return;
    let [name, kind, text] = facts(ref);
    if (mine > 0) {
      const id = me.skills[mine]!;
      const { most } = upgradesOf(id);
      if (me.upgrades[mine] < most) kind = `Upgrade ${me.upgrades[mine] + 1} of ${most}`;
      text = upgrade(id, me.upgrades[mine]);
    }
    const art = 'id' in ref ? ref.id : ref.kind === 'potion' ? 'potion' : ref.kind === 'money' ? 'coin' : null;
    this.prompt.replaceChildren(h('kbd', {}, 'F'), ...(art ? [picture(art)] : []), h('div', {},
      h('p', {}, h('b', { style: `color:${colorOf(ref)}` }, name), h('span', {}, kind)),
      h('p', {}, text, worn ? ` Replaces ${ITEMS[worn].name}.` : '')));
  }

  /** Shown while the key for it is held. */
  showStats(on: boolean) {
    this.stats.hidden = !on;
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

  frame(x: number, z: number, facing: number, view: Snapshot, mouse: { x: number; y: number }, pressed: boolean) {
    this.map.draw(x, z, facing, view.shown);
    this.aim.style.transform = `translate(${mouse.x}px,${mouse.y}px) scale(${pressed ? 0.8 : 1})`;
    if (this.lost.hidden) return;
    const left = (this.lostUntil - Date.now()) / 1000;
    this.leaveFight.hidden = left > 0;
    say(this.lostText, left > 0
      ? `Your character is still out there and can be hit. It falls in ${clock(left)}.`
      : 'Your character has been gone for two minutes. If the server itself is down, the contract still holds your money: the lobby shows when you can take it back.');
  }

  setQuality(quality: Quality) {
    say(this.quality, quality === 'high' ? 'Graphics: high' : 'Graphics: low');
  }
  setSound(on: boolean) {
    this.sound.setAttribute('aria-pressed', String(on));
    this.sound.replaceChildren(picture(on ? 'speaker' : 'silent'));
  }
  setFps(fps: number, api: string) {
    say(this.fps, `${Math.round(fps)} fps ${api}`);
  }
}
