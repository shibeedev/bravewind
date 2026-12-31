import {
  FLAG, HEAVY, MAP, RULES, SKILLS, SNAPSHOT_EVERY, STEP, type CastSlot, type EndMessage, type GameEvent, type MonsterView, type PlayerView, type Seat,
  type Snapshot, type WaitingMessage, type Worn, gunOf, heavyOf, thicketAt,
} from '@arena/shared';
import { Cues } from '../audio/cues.ts';
import { sound } from '../audio/sound.ts';
import type { Fighter, Theatre } from '../scene/theatre.ts';
import { Hud } from '../ui/hud.ts';
import { Labels } from '../ui/labels.ts';
import { Actor } from './actors.ts';
import { Controls } from './controls.ts';
import { Flights } from './flights.ts';
import { Ground } from './ground.ts';
import { Link } from './link.ts';
import { Prediction, ServerClock, type Pose } from './motion.ts';
import { Show } from './show.ts';

/** Others are shown this much in the past, so two snapshots are always at hand to move between. */
const DELAY = SNAPSHOT_EVERY * STEP * 1.8;
const WOUND_WORDS = ['', 'Bruised', 'Bleeding', 'Nearly dead'];
/** Time to see oneself fall before the result covers the screen. */
const FAREWELL_MS = 1500;
const SWING_LOCK = 0.26;

export interface MatchHandlers {
  waiting(m: WaitingMessage): void;
  /** The character is on the map. */
  started(): void;
  over(m: EndMessage): void;
  settled(tx: string): void;
  gone(elsewhere: boolean): void;
  /** The connection broke, until null says it is fine again. */
  line(until: number | null): void;
  /** The player does not want to wait for the connection any longer. */
  giveUp(): void;
}

/** One stay in a room, from the first message to the last. */
export class Match {
  readonly link: Link;
  readonly hud: Hud;
  private readonly theatre: Theatre;
  private readonly on: MatchHandlers;
  private readonly fighter: Fighter;
  private readonly labels: Labels;
  /** From the moment the character is on the map. */
  private controls!: Controls;
  private readonly actors = new Map<number, Actor>();
  private readonly flights: Flights;
  private readonly ground: Ground;
  private readonly show: Show;
  private readonly cues = new Cues();
  private readonly walk = new Prediction();
  private readonly clock = new ServerClock();
  private queue: { t: number; event: GameEvent }[] = [];
  private view: Snapshot | null = null;
  private me: Actor | null = null;
  private over = false;
  private cut = false;
  private closed = false;
  private chain = 0;
  private chainUntil = 0;
  private swingAt = 0;
  /** Looks where it aims until then, and may not attack until then while a skill is cast. */
  private busyUntil = 0;
  private lockUntil = 0;
  private aim = 0;
  private fpsIn = 0;

  constructor(theatre: Theatre, seat: Seat, fighter: Fighter, on: MatchHandlers) {
    this.theatre = theatre;
    this.on = on;
    this.fighter = fighter;
    const { stage, fx } = theatre;
    this.labels = new Labels(document.getElementById('labels')!, stage);
    this.flights = new Flights(fx, stage.app.root, theatre.gear);
    this.ground = new Ground(stage.app.root, theatre.treasure, theatre.gear, fx, this.labels);
    this.hud = new Hud({
      quality: () => {
        theatre.setQuality(stage.quality === 'high' ? 'low' : 'high');
        this.hud.setQuality(stage.quality);
      },
      sound: this.toggleSound,
      giveUp: on.giveUp,
    });
    this.hud.setQuality(stage.quality);
    this.hud.setSound(!sound.levels.muted);
    this.show = new Show({ fx, labels: this.labels, flights: this.flights, hud: this.hud, actors: this.actors, me: () => this.me });
    this.link = new Link(seat, {
      waiting: on.waiting,
      snapshot: (view) => this.hear(view),
      end: (m) => this.end(m),
      settled: (m) => on.settled(m.tx),
      lost: (until) => {
        this.cut = true;
        this.hud.connection(until);
        on.line(until);
      },
      back: () => {
        this.cut = false;
        this.walk.restart();
        this.hud.connection(null);
        on.line(null);
      },
      gone: on.gone,
    });
    theatre.onFrame = this.draw;
  }

  private readonly draw = (dt: number) => this.frame(dt);
  private readonly toggleSound = () => {
    sound.toggle();
    this.hud.setSound(!sound.levels.muted);
  };

  // ---- news from the server

  private hear(view: Snapshot) {
    if (this.over || this.closed) return;
    const first = !this.view;
    this.view = view;
    this.clock.hear(view.t, performance.now() / 1000);
    this.walk.correct(view.me, view.ack);
    if (first) {
      this.controls = new Controls(document.getElementById('scene')!, {
        cast: (slot) => this.cast(slot), pick: () => this.pick(), drink: () => this.able && this.link.drink(), zoom: (steps) => this.theatre.stage.zoomBy(steps),
        mute: this.toggleSound, stats: (on) => this.hud.showStats(on),
      });
      this.me = new Actor(this.theatre.hero(this.fighter.cls, this.fighter.look, true));
      this.actors.set(view.me.id, this.me);
      this.theatre.lookAt(view.me.x, view.me.z);
      this.on.started();
    }
    this.me!.hero!.wear(view.me.worn);
    this.me!.flags = view.me.flags;
    this.place(view.t, view.players, (p) => this.theatre.hero(p.cls, p.look, false), (p) => (p.run ? RULES.runSpeed : 0));
    this.place(view.t, view.monsters, (m) => this.theatre.monster(m.kind, m.small, m.ally), (m) => m.speed);
    const here = new Set([view.me, ...view.players, ...view.monsters].map((u) => u.id));
    for (const [id, actor] of this.actors) if (!here.has(id)) actor.goneAt = Math.min(actor.goneAt, view.t);
    for (const p of view.players) {
      const actor = this.actors.get(p.id)!;
      actor.hero!.wear(p.worn);
      actor.name = p.name;
    }
    // A hidden page draws nothing: old blows must not all land when it comes back.
    for (const event of document.hidden ? [] : view.events) {
      if (this.concernsMe(event)) this.show.play(event, performance.now() / 1000);
      else this.queue.push({ t: view.t, event });
    }
    this.ground.update(view);
    this.hud.update(view);
    this.cues.hear(view);
  }

  /** The own character is shown without delay, and so is everything it does or suffers. */
  private concernsMe(event: GameEvent) {
    const id = this.view!.me.id;
    return ('id' in event && event.id === id && event.e !== 'shoot') || event.e === 'level' || (event.e === 'hurt' && event.mine);
  }

  private place<V extends PlayerView | MonsterView>(t: number, views: V[], make: (v: V) => ConstructorParameters<typeof Actor>[0], speed: (v: V) => number) {
    for (const v of views) {
      let actor = this.actors.get(v.id);
      if (!actor) this.actors.set(v.id, (actor = new Actor(make(v))));
      actor.heard(t, v, speed(v));
      actor.flags = v.flags;
      if (v.wound > actor.wound && !actor.dead && !document.hidden) this.labels.float(WOUND_WORDS[v.wound], v.x, actor.top + (actor.name ? 0.9 : 0.5), v.z, 'wound', 1.3, 0.4);
      actor.wound = v.wound;
    }
  }

  private end(m: EndMessage) {
    this.over = true;
    this.controls?.close();
    const { me } = this;
    if (me && ['killed', 'fell', 'disconnected'].includes(m.reason)) {
      if (!me.dead) sound.play('slain', me);
      this.theatre.fx.death('coat', me.x, me.z);
      me.die();
    }
    if (me && (m.reason === 'extracted' || m.reason === 'late')) this.theatre.fx.levelUp(() => [me.x, 0, me.z]);
    setTimeout(() => this.on.over(m), me ? FAREWELL_MS : 0);
  }

  // ---- the player

  private aimAt() {
    return this.theatre.stage.groundAt(this.controls.mouse.x, this.controls.mouse.y);
  }

  private get able() {
    const { me, view } = this;
    return me && view && !this.over && !this.cut && !(view.me.flags & FLAG.stunned) ? view.me : null;
  }

  private cast(slot: CastSlot) {
    const me = this.able;
    const id = me?.skills[slot];
    if (!me || !id) return;
    const { x, z } = this.aimAt();
    this.link.cast({ slot, ax: x, az: z });
    if (me.cooldowns[slot] > 0) return;
    this.aim = Math.atan2(x - this.me!.x, z - this.me!.z);
    this.busyUntil = this.lockUntil = performance.now() / 1000 + SKILLS[id].cast;
  }

  private pick() {
    const near = this.able && this.ground.nearest(this.me!);
    if (near) this.link.pick(near.id);
  }

  /** Shows the own basic attack at once. The server still decides whether it happens and what it hits. */
  private swing(now: number, a: number, tapped: boolean) {
    const me = this.able;
    if (!(this.controls.attack || tapped) || !me || now < this.swingAt || now < this.lockUntil) return;
    const gun = gunOf(me.worn);
    if (gun && (!me.gun?.ammo || me.gun.loading)) return;
    const n = now < this.chainUntil ? this.chain : 0;
    const heavy = heavyOf(me.worn);
    this.swingAt = Math.max(this.swingAt, now - 0.05) + 1 / me.stats.speed;
    this.busyUntil = now + (heavy ? HEAVY[heavy].lands + 0.12 : SWING_LOCK);
    this.chain = (n + 1) % (heavy ? 2 : 3);
    this.chainUntil = now + (heavy ? HEAVY[heavy].pace : 0) + 1.1;
    this.aim = a;
    this.show.swing(this.me!, n, a);
    this.show.foretold(now);
  }

  private steer(dt: number, now: number): Pose {
    const { me, view, controls, walk } = this;
    const aim = this.aimAt();
    const [mx, mz] = this.able ? controls.direction : [0, 0];
    this.swing(now, Math.atan2(aim.x - me!.x, aim.z - me!.z), controls.tapped);
    walk.advance(dt, mx, mz, (q) => this.link.input({ q, mx, mz, ax: aim.x, az: aim.z, attack: controls.takeAttack() }));
    const at = walk.at();
    const running = (mx !== 0 || mz !== 0) && view!.me.speed > 0;
    me!.hero!.faint = view!.me.hidden && (thicketAt(MAP, at) !== undefined || (view!.me.flags & FLAG.vanished) !== 0);
    let { a } = me!;
    if (now < this.busyUntil) {
      if (this.beaming) this.aim = Math.atan2(aim.x - at.x, aim.z - at.z);
      a = this.aim;
    } else if (running) a = Math.atan2(mx, mz);
    else if (this.able) a = Math.atan2(aim.x - at.x, aim.z - at.z);
    return { ...at, a, speed: running ? view!.me.speed : 0 };
  }
  /** The frost beam follows the cursor while it lasts. */
  private get beaming() {
    const { skills, cooldowns, full } = this.view!.me;
    return skills.some((id, i) => id === 'frostBeam' && full[i] - cooldowns[i] < SKILLS.frostBeam.lasts);
  }

  // ---- every frame

  private frame(dt: number) {
    const { me, view, theatre, actors } = this;
    if (!view || !me) return;
    const now = performance.now() / 1000;
    const time = this.clock.at(now) - DELAY;
    const { fx, stage } = theatre;
    this.queue = this.queue.filter(({ t, event }) => {
      if (t > time) return true;
      this.show.play(event, now);
      return false;
    });
    me.tick(dt, this.over ? { x: me.x, z: me.z, a: me.a, speed: 0 } : this.steer(dt, now), fx, stage.time);
    for (const [id, actor] of actors) {
      if (actor === me) continue;
      if (actor.over || (actor.goneAt <= time && !actor.dead)) {
        actor.destroy();
        actors.delete(id);
      } else {
        actor.tick(dt, actor.track.at(time), fx, stage.time);
        if (actor.name && !actor.dead) this.labels.pin(`name${id}`, actor.name, actor.x, actor.top + 0.4, actor.z, 'name');
      }
    }
    this.flights.tick(dt);
    this.ground.tick(dt, stage.time, me);
    this.hud.offer(this.over ? null : this.ground.nearest(me)?.ref ?? null, view.me);
    theatre.reveal(me);
    const { mouse } = this.controls;
    const aim = this.aimAt();
    const lead = (d: number, most: number) => Math.max(-most, Math.min(most, d * 0.12));
    theatre.follow(me.x + lead(aim.x - me.x, 1.6), me.z + lead(aim.z - me.z, 1.2), dt);
    this.hud.frame(me.x, me.z, me.a, view, mouse, this.controls.attack);
    this.labels.tick(dt);
    this.fpsIn -= dt;
    if (this.fpsIn < 0) {
      this.fpsIn = 0.5;
      this.hud.setQuality(stage.quality);
      this.hud.setFps(stage.fps, stage.api);
    }
  }

  /** What the own fighter had on last. */
  get worn(): Worn | undefined {
    return this.view?.me.worn;
  }

  close() {
    this.link.close();
    this.clear();
  }

  /** Takes everything off the stage. The connection stays, for the news about the payment. */
  clear() {
    if (this.closed) return;
    this.closed = true;
    this.controls?.close();
    for (const actor of this.actors.values()) actor.destroy();
    this.actors.clear();
    this.flights.clear();
    this.ground.clear();
    this.labels.clear();
    this.hud.root.remove();
    if (this.theatre.onFrame !== this.draw) return;
    this.theatre.onFrame = null;
    this.theatre.reveal(null);
  }
}
