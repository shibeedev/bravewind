import type * as pc from 'playcanvas';
import { GATES, ITEMS, PLAIN_LOOK, RULES, distance, type ClassId, type GameEvent, type LootRef, type Look, type Point } from '@arena/shared';
import { drawOpenGate } from '../scene/gate.ts';
import type { Shot } from '../scene/stage.ts';
import type { Theatre } from '../scene/theatre.ts';
import { drawGlow } from '../scene/treasure.ts';
import type { Hud } from '../ui/hud.ts';
import { Labels } from '../ui/labels.ts';
import { Actor } from './actors.ts';
import { Flights } from './flights.ts';
import { Show } from './show.ts';

export type LessonId = 'carry' | 'grow' | 'rob' | 'leave';

type Cue = [at: number, run: () => void];
interface Walk {
  to: () => Point;
  stop: number;
  from: number;
  speed: number;
}
interface Part {
  actor: Actor;
  walk?: Walk;
  purse?: number;
}

const SCENE_SECONDS = 3.8;
const PAID_AT = 2.3;
const [OWN, RIVAL, ZOMBIES] = [1, 2, [3, 4]];
const SPOT = { x: 2.4, z: 1.4 };
const LOOT_AT = { x: SPOT.x - 1.05, z: SPOT.z + 1 };
const GATE = GATES[2];
const RIVAL_LOOK: Look = { ...PLAIN_LOOK, gender: 'female', hair: 1, hairColor: 2, skin: 1, outfit: 1 };
const SHOTS: Record<LessonId, Shot> = {
  carry: { at: [SPOT.x, 1.45, SPOT.z], pitch: 28, yaw: 4, far: 11.5, sharp: 0.6 },
  grow: { at: [SPOT.x, 1.35, SPOT.z], pitch: 34, yaw: -6, far: 11.5, sharp: 0.6 },
  rob: { at: [SPOT.x, 1.45, SPOT.z], pitch: 28, yaw: 4, far: 11.5, sharp: 0.6 },
  leave: { at: [GATE.x, 1.3, GATE.z - 0.5], pitch: 24, yaw: 6, far: 13.5, sharp: 0.6 },
};
const angle = (from: Point, to: Point) => Math.atan2(to.x - from.x, to.z - from.z);

export class Lesson {
  private readonly theatre: Theatre;
  private readonly fighter: { cls: ClassId; look: Look };
  private readonly labels: Labels;
  private readonly show: Show;
  private readonly actors = new Map<number, Actor>();
  private readonly flights: Flights;
  private parts: Part[] = [];
  private cues: Cue[] = [];
  private id: LessonId = 'carry';
  private began = 0;
  private time = 0;
  private loot: { e: pc.Entity; ref: LootRef; from: Point; since: number } | null = null;
  private readonly over: (id: LessonId) => void;

  constructor(theatre: Theatre, fighter: { cls: ClassId; look: Look }, over: (id: LessonId) => void) {
    this.theatre = theatre;
    this.fighter = fighter;
    this.over = over;
    this.labels = new Labels(document.getElementById('labels')!, theatre.stage);
    this.flights = new Flights(theatre.fx, theatre.stage.app.root, theatre.gear);
    const hud = { hurt: () => {} } as Hud;
    this.show = new Show({ fx: theatre.fx, labels: this.labels, flights: this.flights, hud, actors: this.actors, me: () => this.actors.get(OWN) ?? null });
    theatre.leave();
    theatre.onFrame = () => this.frame();
  }

  start(id: LessonId) {
    this.clear();
    this.id = id;
    this.began = performance.now();
    this.time = 0;
    const [x, , z] = SHOTS[id].at;
    this.theatre.lookAt(x, z);
    this[id]();
  }

  private clear() {
    for (const actor of this.actors.values()) actor.destroy();
    this.actors.clear();
    this.parts = [];
    this.lay(null);
    this.theatre.fx.cleanGround();
    this.labels.clear();
  }

  close() {
    this.clear();
    this.theatre.onFrame = null;
  }

  private carry() {
    const own = this.add(OWN, { x: SPOT.x - 0.95, z: SPOT.z });
    const rival = this.add(RIVAL, { x: SPOT.x + 1.15, z: SPOT.z }, undefined, undefined, 'archer');
    own.actor.a = angle(own.actor, rival.actor);
    rival.actor.a = angle(rival.actor, own.actor);
    const both = [own, rival];
    this.cues = [
      [0.2, () => both.forEach(({ actor }) => {
        this.play({ e: 'drop', x: actor.x, z: actor.z });
        this.labels.float(`Stake ${RULES.stakeXlm} XLM`, actor.x, 2.4, actor.z, 'level', 1.1, 0.5);
      })],
      [1.3, () => both.forEach((part) => (part.purse = RULES.stakeXlm))],
      [1.6, () => (own.walk = { to: () => rival.actor, stop: 1.35, from: 0, speed: RULES.runSpeed })],
      [1.9, () => this.play({ e: 'swing', id: RIVAL, n: 0, a: angle(rival.actor, own.actor) })],
      ...this.fight(own, rival, RIVAL, 2.3, 3, false),
    ];
  }

  private grow() {
    const own = this.add(OWN, SPOT);
    const [a, b] = [{ x: 1.4, z: 0.4 }, { x: -3.2, z: 0.6 }].map((from, i) =>
      this.add(ZOMBIES[i], { x: SPOT.x + from.x, z: SPOT.z + from.z }, { to: () => own.actor, stop: 1.35, from: 0, speed: 2.4 }));
    own.actor.a = angle(own.actor, a.actor);
    this.cues = [
      ...this.fight(own, a, ZOMBIES[0], 0.2, 2), ...this.fight(own, b, ZOMBIES[1], 1.05, 2),
      [1.75, () => {
        this.lay({ kind: 'item', id: 'thornMail' }, b.actor);
        own.walk = { to: () => LOOT_AT, stop: 0.1, from: 2, speed: RULES.runSpeed };
      }],
      [2.4, () => {
        this.lay(null);
        own.actor.hero!.wear(['thornMail', null, null]);
        this.labels.float(ITEMS.thornMail.name, own.actor.x, 2.4, own.actor.z, 'heal', 0.7, 0.5);
      }],
      [2.9, () => this.play({ e: 'level', id: OWN })],
    ];
  }

  private rob() {
    const rival = this.add(RIVAL, { x: SPOT.x + 1, z: SPOT.z }, undefined, RULES.stakeXlm, 'archer');
    const own = this.add(OWN, { x: SPOT.x - 1.3, z: SPOT.z + 0.6 }, { to: () => rival.actor, stop: 1.35, from: 0.1, speed: RULES.runSpeed }, RULES.stakeXlm);
    rival.actor.a = angle(rival.actor, own.actor);
    rival.actor.hero!.wear(['ak', null, null]);
    this.cues = [
      ...this.fight(own, rival, RIVAL, 0.75, 3),
      [1.72, () => {
        rival.actor.hero!.wear([null, null, null]);
        rival.actor.hero!.hand.enabled = false;
        this.lay({ kind: 'item', id: 'ak' }, rival.actor);
      }],
      [1.9, () => {
        rival.purse = undefined;
        own.purse = RULES.stakeXlm * 2;
        this.play({ e: 'drop', x: own.actor.x, z: own.actor.z });
        this.labels.float(`+${RULES.stakeXlm} XLM`, own.actor.x, 2.4, own.actor.z, 'level', 0.9, 0.2);
      }],
      [2.75, () => (own.walk = { to: () => LOOT_AT, stop: 0.1, from: 0, speed: RULES.runSpeed })],
      [3.05, () => {
        this.lay(null);
        this.labels.float(ITEMS.ak.name, own.actor.x, 2.4, own.actor.z, 'heal', 0.75, 0.3);
      }],
    ];
  }

  private leave() {
    const own = this.add(OWN, { x: GATE.x, z: GATE.z - 2.6 }, { to: () => GATE, stop: 0.1, from: 0, speed: RULES.runSpeed }, RULES.stakeXlm * 2);
    const paid = RULES.stakeXlm * 2 * (1 - RULES.feeBps / 10_000);
    this.cues = [[PAID_AT, () => {
      own.purse = undefined;
      this.theatre.fx.levelUp(() => [own.actor.x, 0, own.actor.z]);
      this.labels.float(`${paid} XLM in your wallet`, own.actor.x, 2.7, own.actor.z, 'level', 1.5, 0.5);
    }]];
  }

  private add(id: number, at: Point, walk?: Walk, purse?: number, cls = this.fighter.cls): Part {
    const { theatre } = this;
    const rig = ZOMBIES.includes(id) ? theatre.monster('zombie', false, false) : theatre.hero(cls, id === OWN ? this.fighter.look : RIVAL_LOOK, id === OWN);
    const part: Part = { actor: Object.assign(new Actor(rig), at), walk, purse };
    if (walk) part.actor.a = angle(at, walk.to());
    this.actors.set(id, part.actor);
    this.parts.push(part);
    return part;
  }

  private lay(ref: LootRef | null, from: Point = LOOT_AT) {
    this.loot?.e.destroy();
    this.loot = ref && { e: this.theatre.treasure.make(ref), ref, from: { x: from.x, z: from.z }, since: this.time };
    if (this.loot) this.theatre.stage.app.root.addChild(this.loot.e);
  }

  private floatLoot({ e, ref, from, since }: NonNullable<Lesson['loot']>) {
    const { fx, stage } = this.theatre;
    const age = this.time - since;
    const flown = Math.min(1, age / 0.4);
    const x = from.x + (LOOT_AT.x - from.x) * flown;
    const z = from.z + (LOOT_AT.z - from.z) * flown;
    e.setLocalPosition(x, 0.6 + 0.5 * (1 - flown) + 2.4 * flown * (1 - flown) + Math.sin(stage.time * 2.2) * 0.09, z);
    e.setLocalEulerAngles(18, age * 70, 0);
    drawGlow(fx, ref, { x, z }, stage.time * 3);
  }

  private play(event: GameEvent) {
    this.show.play(event, this.theatre.stage.time);
  }

  private fight(by: Part, foe: Part, id: number, from: number, blows: number, kills = true): Cue[] {
    return Array.from({ length: blows }, (_, n): Cue[] => {
      const at = from + n * 0.4;
      const a = () => angle(by.actor, foe.actor);
      const hit = (): void => {
        this.play({ e: 'hurt', id, amount: 12, a: a(), mine: true });
        if (kills && n === blows - 1) this.play({ e: 'die', id, x: foe.actor.x, z: foe.actor.z });
      };
      return [[at, () => {
        by.actor.a = a();
        this.play({ e: 'swing', id: OWN, n, a: a() });
      }], [at + 0.16, hit]];
    }).flat();
  }

  private frame() {
    const { theatre, labels, id } = this;
    const { stage, fx } = theatre;
    const before = this.time;
    this.time = (performance.now() - this.began) / 1000;
    const dt = this.time - before;
    for (const [at, run] of this.cues) if (at > before && at <= this.time) run();
    const narrow = innerWidth < 900;
    const far = SHOTS[id].far * (narrow ? 1 : Math.max(1, 1440 / innerWidth));
    stage.film({ ...SHOTS[id], far }, narrow);
    if (id === 'leave') this.gate();
    if (this.loot) this.floatLoot(this.loot);
    for (const { actor, walk, purse } of this.parts) {
      let speed = 0;
      if (walk && !actor.dead && this.time >= walk.from) {
        const to = walk.to();
        const left = distance(actor.x, actor.z, to.x, to.z) - walk.stop;
        if (left > 0.02) {
          const step = Math.min(left, walk.speed * dt);
          actor.a = angle(actor, to);
          actor.x += Math.sin(actor.a) * step;
          actor.z += Math.cos(actor.a) * step;
          speed = walk.speed;
        }
      }
      actor.tick(dt, { x: actor.x, z: actor.z, a: actor.a, speed }, fx, stage.time);
      if (purse && !actor.dead) labels.pin(`purse ${this.parts.findIndex((p) => p.actor === actor)}`, `${purse} XLM`, actor.x, 2.85, actor.z, 'purse');
    }
    this.flights.tick(dt);
    labels.tick(dt);
    if (this.time >= SCENE_SECONDS) {
      this.over(id);
      if (this.id === id && this.time >= SCENE_SECONDS) this.start(id);
    }
  }

  private gate() {
    drawOpenGate(this.theatre.fx, GATE, this.theatre.stage.time);
    const own = this.actors.get(OWN)!;
    if (distance(own.x, own.z, GATE.x, GATE.z) > 0.2 || this.time > PAID_AT) return;
    const left = Math.max(1, Math.ceil(((PAID_AT - this.time) / (PAID_AT - 0.6)) * RULES.extractSeconds));
    this.labels.pin('left', String(left), own.x, 2.4, own.z, 'countdown');
  }
}
