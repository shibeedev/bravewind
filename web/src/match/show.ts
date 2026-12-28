import type { GameEvent, MonsterId, SkillId } from '@arena/shared';
import type { CubeKind, Effects } from '../scene/effects.ts';
import type { Vec } from '../scene/mesh.ts';
import { light, random as R } from '../scene/particles.ts';
import { MonsterRig } from '../scene/monster.ts';
import type { Hud } from '../ui/hud.ts';
import type { Labels } from '../ui/labels.ts';
import type { Actor } from './actors.ts';
import type { Flights } from './flights.ts';

const REMAINS: Record<MonsterId, CubeKind> = { zombie: 'cloth', elite: 'cloth', bloater: 'plum', hound: 'fur', boss: 'plum' };
const TRAIL_COLOR: Vec = [0.75, 0.92, 1];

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
    hero.swing(n, (a * 180) / Math.PI);
    if (hero.cls !== 'warrior') return;
    const { fx } = this.s;
    const storm = hero.gear.sparks;
    const trail = fx.trail({
      at: () => hero.blade().map((v): Vec => [v.x, v.y, v.z]) as [Vec, Vec], around: () => [actor.x, 1, actor.z], width: 0,
      color: storm ? [0.35, 0.9, 1] : hero.gear.steel ? [1, 0.95, 0.75] : TRAIL_COLOR, life: 0.16,
    });
    fx.run(n === 2 ? 0.34 : 0.26, () => {}, () => (trail.on = false));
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
      case 'bolt': return fx.bolt(event.x, event.z);
      case 'cloud': return fx.cloud(event.what, event.x, event.z, event.r, event.lasts);
      case 'warn': return fx.warn(event.x, event.z, event.r, event.lasts);
      case 'arc': return fx.arc([event.x1, 1.1, event.z1], [event.x2, 1.1, event.z2]);
      case 'hook': {
        const actor = actors.get(event.id);
        if (actor) fx.hook(() => [actor.x, 1.1, actor.z], [event.x, 1, event.z]);
        return;
      }
      case 'act': {
        const rig = actors.get(event.id)?.rig;
        if (rig instanceof MonsterRig) rig.act(event.act);
        return;
      }
      case 'level': {
        const me = this.s.me();
        if (!me) return;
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
    // A bloater bursts instead of falling over: its blast is an event of its own.
    if (rig instanceof MonsterRig && rig.kind === 'bloater') rig.root.enabled = false;
    else this.s.fx.death(rig instanceof MonsterRig ? REMAINS[rig.kind] : 'coat', x, z, rig instanceof MonsterRig && rig.kind === 'boss' ? 4 : 1);
    actor.die();
  }

  private blast({ what, x, z, r }: GameEvent & { e: 'blast' }) {
    const { fx } = this.s;
    switch (what) {
      case 'orb': return fx.orbBlast(x, z);
      case 'fireball': return fx.fireBlast(x, z);
      case 'bomb': return fx.explode(x, z, r);
      case 'bloater':
      case 'boss': return fx.bloaterBurst(x, z, r);
      case 'slam': return fx.slam(x, z, r);
      case 'skyfall': return fx.slam(x, z, r, true);
      case 'ring': return fx.poisonRing(x, z, r);
    }
  }

  private cast({ id, skill, x, z, a }: GameEvent & { e: 'cast' }) {
    const actor = this.s.actors.get(id);
    const hero = actor?.hero;
    if (!actor || !hero) return;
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
      case 'dashSlash': {
        const trail = fx.trail({ at: (): Vec => [actor.x, 0.9, actor.z], width: 0.16, color: TRAIL_COLOR, life: 0.3 });
        fx.run(0.34, () => fx.dust(actor.x, actor.z, 1), () => (trail.on = false));
        return;
      }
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

