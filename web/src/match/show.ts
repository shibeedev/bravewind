import { EFFECTS, FLAG, HEAVY, ITEM_EFFECTS, type BlastKind, type ClassId, type GameEvent, type HeavyId, type MonsterId, type SkillId } from '@arena/shared';
import { sound, type SoundId } from '../audio/sound.ts';
import type { CubeKind, Effects } from '../scene/effects.ts';
import type { Vec } from '../scene/mesh.ts';
import { light, random as R } from '../scene/particles.ts';
import { MonsterRig } from '../scene/monster.ts';
import { crack, cry, curse, drain, groundFire, hammer, meteor, snap, stones, vanish, well, wellBlast } from '../scene/spells.ts';
import type { Hud } from '../ui/hud.ts';
import type { Labels } from '../ui/labels.ts';
import type { Actor } from './actors.ts';
import type { Flights } from './flights.ts';

const REMAINS: Record<MonsterId, CubeKind> = { zombie: 'cloth', elite: 'cloth', bloater: 'plum', hound: 'fur', boss: 'plum' };
const TRAIL_COLOR: Vec = [0.75, 0.92, 1];
const BLOWS: Record<ClassId, SoundId> = { warrior: 'swing', archer: 'bow', mage: 'orb', assassin: 'stab' };
const HEAVY_BLOWS: Record<HeavyId, SoundId> = { greatsword: 'cleave', warhammer: 'heave' };
/** Skills that are not here are heard by what they do: a blast or a cloud. */
const CASTS: Partial<Record<SkillId, SoundId>> = {
  bullRush: 'rush', falconDive: 'falcon', vanish: 'vanish', fireball: 'fireball', fireBomb: 'throw', lightning: 'charge', frostBeam: 'frost', blink: 'blink',
  stoneShield: 'stones', mend: 'mend', callHound: 'hound', walkingBomb: 'corpse', skyfall: 'leap', thunderstorm: 'storm', berserk: 'berserk',
  lifeDrain: 'drain', rollingBoulder: 'boulder', bearTrap: 'trap', whirlingBlades: 'blades', warCry: 'cry', meteorShower: 'meteors',
};
const BLASTS: Record<BlastKind, SoundId> = {
  orb: 'pop', fireball: 'fireblast', bomb: 'explode', bloater: 'burst', boss: 'bossburst', slam: 'slam', skyfall: 'meteor', ring: 'poison',
  curse: 'curse', stones: 'stoneburst', meteor: 'explode', well: 'wellburst', hammer: 'hammer',
};

export interface Scene {
  fx: Effects;
  labels: Labels;
  flights: Flights;
  hud: Hud;
  actors: Map<number, Actor>;
  me(): Actor | null;
}

/** Turns what the server reported into movement, effects and numbers. It never decides anything. */
export class Show {
  /** Until then a swing of the own character was already shown when the button was pressed. */
  private swungUntil = 0;
  private readonly s: Scene;
  constructor(scene: Scene) {
    this.s = scene;
  }

  /** Shows the own swing at once. */
  swing(actor: Actor, n: number, a: number) {
    const { hero } = actor;
    if (!hero) return;
    const haste = 1 + (hero.gear.frenzy ? ITEM_EFFECTS.frenzySpeed : 0) + (actor.flags & FLAG.hasted ? EFFECTS.haste : 0);
    hero.swing(n, (a * 180) / Math.PI, haste);
    const { fx } = this.s;
    if (hero.armed) return this.muzzle(actor, a);
    const { heavy } = hero;
    sound.play(heavy ? HEAVY_BLOWS[heavy] : hero.cls === 'warrior' && n === 2 ? 'swing_heavy' : BLOWS[hero.cls], actor);
    const storm = hero.gear.sparks;
    const ribbon = (left: boolean, lasts: number, life: number, color: Vec) => {
      const trail = fx.trail({ at: () => hero.blade(left).map((v): Vec => [v.x, v.y, v.z]) as [Vec, Vec], around: () => [actor.x, 1, actor.z], width: 0, color, life });
      fx.run(lasts / haste, () => {}, () => (trail.on = false));
    };
    if (heavy) return ribbon(false, HEAVY[heavy].lands + 0.12, 0.24, heavy === 'greatsword' ? [1, 0.82, 0.6] : [1, 0.75, 0.42]);
    const color: Vec = storm ? [0.35, 0.9, 1] : hero.gear.steel ? [1, 0.95, 0.75] : hero.cls === 'assassin' ? [0.8, 0.62, 1] : TRAIL_COLOR;
    if (hero.cls === 'assassin') for (const left of [false, true]) ribbon(left, 0.24, 0.12, color);
    if (hero.cls === 'warrior') ribbon(false, n === 2 ? 0.34 : 0.26, 0.16, color);
  }
  /** Fire at the end of the barrel, a case flying off, and a little kick. */
  private muzzle(actor: Actor, a: number) {
    const { fx } = this.s;
    const hero = actor.hero!;
    const big = hero.armed === 'pistol' ? 1.25 : 1;
    sound.play(hero.armed === 'pistol' ? 'pistol' : 'rifle', actor);
    const at = (): Vec => {
      const p = hero.tip();
      return [p.x, p.y, p.z];
    };
    const size = R(0.8, 1.2) * big;
    fx.run(0.05, () => {
      const [x, y, z] = at();
      const end: Vec = [x + Math.sin(a) * 0.55 * size, y, z + Math.cos(a) * 0.55 * size];
      fx.line(fx.hot, [x, y, z], end, 0.1 * size, 0.01, light(1, 0.85, 0.5, 1), light(1, 0.6, 0.2, 0));
      fx.billboard(fx.hot, x, y, z, 0.13 * size, light(1, 0.9, 0.6, 0.9));
      fx.billboard(fx.glow, x, y, z, 0.7 * size, light(1, 0.65, 0.25, 0.7));
    });
    const [x, y, z] = at();
    fx.lamp(x, y, z, [1, 0.75, 0.4], 1.1 * big, 4.5, 0.07);
    fx.cube('gold', x - Math.sin(a) * 0.55, y, z - Math.cos(a) * 0.55, Math.cos(a) * R(1.4, 2.4), R(1.4, 2.4), -Math.sin(a) * R(1.4, 2.4), 0.045, 0.6);
    if (actor === this.s.me()) fx.shake(0.045 * big, actor.x, actor.z);
  }
  /** Tells that the next swing event of the own character is old news. */
  foretold(time: number) {
    this.swungUntil = time + 0.4;
  }

  play(event: GameEvent, time: number) {
    const { fx, actors, labels, flights } = this.s;
    switch (event.e) {
      case 'swing': {
        const actor = actors.get(event.id);
        if (actor && !(actor === this.s.me() && time < this.swungUntil)) this.swing(actor, event.n, event.a);
        return;
      }
      case 'shoot': return flights.add(event.id, event.shot, event.x, event.z, event.a, event.speed, event.reach);
      case 'shotEnd': return flights.end(event.shot, event.x, event.z, event.hit);
      case 'cast': return this.cast(event);
      case 'hurt': return this.hurt(event);
      case 'heal': {
        const actor = actors.get(event.id);
        if (actor && actor === this.s.me()) labels.float(`+${event.amount}`, actor.x, 2.2, actor.z, 'heal');
        return;
      }
      case 'die': return this.die(event.id, event.x, event.z);
      case 'blast': return this.blast(event);
      case 'bolt':
        sound.play('bolt', event);
        return fx.bolt(event.x, event.z);
      case 'cloud':
        sound.play(event.what === 'smoke' ? 'smoke' : event.what === 'fire' ? 'fireblast' : 'gas', event, event.what === 'fire' ? 0.5 : 1);
        if (event.what === 'fire') return groundFire(fx, event.x, event.z, event.r, event.lasts);
        return fx.cloud(event.what, event.x, event.z, event.r, event.lasts);
      case 'warn':
        sound.play('warn', event);
        return fx.warn(event.x, event.z, event.r, event.lasts);
      case 'drain': {
        const [from, to] = [actors.get(event.to), actors.get(event.id)];
        return from && to && drain(fx, from, to);
      }
      case 'crack':
        sound.play('quake', event);
        return crack(fx, event.x, event.z, event.a, event.long);
      case 'meteor': return meteor(fx, event.x, event.z, event.lasts);
      case 'well':
        sound.play('well', event);
        return well(fx, event.x, event.z, event.r, event.lasts);
      case 'snap':
        sound.play('snap', event);
        return snap(fx, event.x, event.z);
      case 'arc':
        sound.play('zap', { x: event.x2, z: event.z2 });
        return fx.arc([event.x1, 1.1, event.z1], [event.x2, 1.1, event.z2]);
      case 'hook': {
        const actor = actors.get(event.id);
        if (!actor) return;
        sound.play('hook', actor);
        return fx.hook(() => [actor.x, 1.1, actor.z], [event.x, 1, event.z]);
      }
      case 'act': {
        const actor = actors.get(event.id);
        if (!(actor?.rig instanceof MonsterRig)) return;
        if (event.act === 'swell' || event.act === 'call') sound.play(event.act, actor);
        return actor.rig.act(event.act);
      }
      case 'level': {
        const me = this.s.me();
        if (!me) return;
        sound.play('level');
        fx.levelUp(() => [me.x, 0, me.z]);
        labels.float('Level up!', me.x, 2.6, me.z, 'level', 1.5, 0.8);
        return;
      }
      case 'drop':
        fx.burst('gold', 10, event.x, 0.5, event.z, 1.6, 1.4, [0.03, 0.07], [0.4, 0.9]);
    }
  }

  private hurt({ id, amount, a, mine }: GameEvent & { e: 'hurt' }) {
    const { fx, labels, hud, actors } = this.s;
    const target = actors.get(id);
    if (!target || target.dead) return;
    const own = target === this.s.me();
    sound.play(own ? 'hurt' : 'hit', target, own || mine ? 1 : 0.45);
    target.rig.hit();
    fx.bleed(target.x, 1.1, target.z, a);
    fx.sparks(target.x - Math.sin(a) * 0.35, 1.1, target.z - Math.cos(a) * 0.35);
    if (own) {
      labels.float(`-${amount}`, target.x + R(-0.3, 0.3), 2.2, target.z, 'taken');
      fx.shake(0.2, target.x, target.z);
      hud.hurt();
    } else if (mine) {
      labels.float(String(amount), target.x + R(-0.35, 0.35), target.top, target.z, 'dealt');
      fx.shake(0.1, target.x, target.z);
    }
  }

  private die(id: number, x: number, z: number) {
    const actor = this.s.actors.get(id);
    if (!actor || actor.dead) return;
    const { rig } = actor;
    if (!(rig instanceof MonsterRig)) sound.play('slain', actor);
    else if (rig.kind !== 'bloater') sound.play(rig.kind === 'boss' ? 'bossfall' : 'fall', actor, 1, rig.kind === 'hound' ? 1.2 : 1);
    // A bloater bursts instead of falling over: its blast is an event of its own.
    if (rig instanceof MonsterRig && rig.kind === 'bloater') rig.root.enabled = false;
    else this.s.fx.death(rig instanceof MonsterRig ? REMAINS[rig.kind] : 'coat', x, z, rig instanceof MonsterRig && rig.kind === 'boss' ? 4 : 1);
    actor.die();
  }

  private blast({ what, x, z, r }: GameEvent & { e: 'blast' }) {
    const { fx } = this.s;
    sound.play(BLASTS[what], { x, z });
    switch (what) {
      case 'orb': return fx.orbBlast(x, z);
      case 'fireball': return fx.fireBlast(x, z);
      case 'bomb': return fx.explode(x, z, r);
      case 'bloater':
      case 'boss': return fx.bloaterBurst(x, z, r);
      case 'slam': return fx.slam(x, z, r);
      case 'skyfall': return fx.slam(x, z, r, true);
      case 'ring': return fx.poisonRing(x, z, r);
      case 'curse': return curse(fx, x, z, r);
      case 'stones': return stones(fx, x, z, r);
      case 'meteor': return fx.explode(x, z, r);
      case 'well': return wellBlast(fx, x, z, r);
      case 'hammer': return hammer(fx, x, z, r);
    }
  }

  private cast({ id, skill, x, z, a }: GameEvent & { e: 'cast' }) {
    const actor = this.s.actors.get(id);
    const hero = actor?.hero;
    if (!actor || !hero) return;
    const heard = CASTS[skill];
    if (heard) sound.play(heard, actor);
    hero.castSkill(skill, (a * 180) / Math.PI);
    this.flourish(skill, actor, x, z);
  }

  private flourish(skill: SkillId, actor: Actor, x: number, z: number) {
    const { fx, flights } = this.s;
    const hand = (): Vec => {
      const p = actor.hero!.tip();
      return [p.x, p.y, p.z];
    };
    switch (skill) {
      case 'fireBomb': return flights.lob(hand(), x, z, 0.24, 0.55);
      case 'skyfall': return actor.jump({ x, z }, 0.7);
      case 'blink':
        fx.blink(actor.x, actor.z);
        fx.run(0.12, () => {}, () => fx.blink(actor.x, actor.z));
        return;
      case 'frostBeam':
        return fx.frost(() => (actor.dead ? null : [hand(), [actor.x + Math.sin(actor.a) * 9.5, 0.2, actor.z + Math.cos(actor.a) * 9.5]]), 1.5);
      case 'bullRush': {
        const trail = fx.trail({ at: (): Vec => [actor.x, 0.9, actor.z], width: 0.2, color: [1, 0.72, 0.4], life: 0.3 });
        fx.run(0.34, () => {
          fx.dust(actor.x, actor.z, 2);
          fx.billboard(fx.glow, actor.x + Math.sin(actor.a) * 0.6, 1, actor.z + Math.cos(actor.a) * 0.6, 1.1, light(1, 0.7, 0.35, 0.5));
        }, () => (trail.on = false));
        return;
      }
      case 'vanish': return vanish(fx, actor.x, actor.z);
      case 'warCry': return cry(fx, actor);
      case 'thunderstorm':
        return fx.run(5, (t) => {
          const f = Math.min(1, t * 3, 5 - t);
          fx.circle(fx.glow, actor.x, actor.z, 6, 0.25, light(0.6, 0.5, 1, 0.5 * f), light(0.6, 0.5, 1, 0));
          if (R() < 0.3) fx.cube('blue', actor.x + R(-5, 5), R(0.5, 3), actor.z + R(-5, 5), 0, 1, 0, R(0.04, 0.08), 0.3);
        });
      case 'stoneShield': return fx.burst('stone', 18, actor.x, 0.3, actor.z, 2, 2.4, [0.08, 0.18], [0.4, 0.8], 0.6);
      case 'berserk': return fx.burst('red', 40, actor.x, 1, actor.z, 4, 1, [0.06, 0.14], [0.3, 0.7], 0.4);
      case 'mend': return fx.burst('green', 24, actor.x, 0.6, actor.z, 1.6, 1, [0.05, 0.11], [0.5, 1], 0.5);
      case 'callHound':
      case 'walkingBomb': return fx.dust(x, z, 20);
      default:
    }
  }
}

