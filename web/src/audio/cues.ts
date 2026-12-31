import { FLAG, RULES, gunOf, type Notice, type PlayerView, type SelfView, type Snapshot } from '@arena/shared';
import { sound, type SoundId } from './sound.ts';

const LOW = 0.3;

function noticeSound(n: Notice): SoundId {
  switch (n.n) {
    case 'leaving': return 'bell';
    case 'immortalLost': return 'broken';
    case 'killed': return 'kill';
    case 'picked': return n.ref.kind === 'money' ? 'coins' : n.ref.kind === 'chest' || n.ref.kind === 'crate' ? 'chest' : 'pick';
    case 'upgraded': return 'upgrade';
    case 'lastMinutes': return 'clock';
    case 'refused':
    case 'exitImmortal': return 'deny';
  }
}

/** Sounds for what only shows in the state of a match: news, a potion, a gun being loaded, low health and the wait at the exit. */
export class Cues {
  private last: Snapshot | null = null;

  hear(view: Snapshot) {
    const { last } = this;
    const { me } = view;
    this.last = view;
    for (const n of view.notices) sound.play(noticeSound(n));
    if (me.health > 0 && me.health < me.maxHealth * LOW) sound.play('heart');
    if (!last) return;
    if (me.potions < last.me.potions) sound.play('drink');
    const step = Math.floor(me.leaving);
    if (step >= 0 && step !== Math.floor(last.me.leaving)) sound.play('tick', undefined, 1, 1 + (step / RULES.extractSeconds) * 0.5);
    this.loads(me, last.me);
    for (const p of view.players) {
      const before = last.players.find(({ id }) => id === p.id);
      if (before) this.loads(p, before);
    }
  }

  private loads(now: SelfView | PlayerView, before: SelfView | PlayerView) {
    const gun = gunOf(now.worn);
    if (gun && now.flags & FLAG.reloading && !(before.flags & FLAG.reloading)) sound.play(gun === 'ak' ? 'reload_rifle' : 'reload_pistol', now);
  }
}
