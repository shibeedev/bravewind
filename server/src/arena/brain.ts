import {
  BODY, CAMPS, EFFECTS, FLAG, GATES, MONSTERS, MONSTER_EFFECTS as FX, POTION, RULES, SKILLS, STEP, angleBetween, buildingAt, clamp, distance, settle,
  walled, type Building, type CastMessage, type CastSlot, type GameMap, type InputMessage, type MonsterId, type Point, type SelfView, type Snapshot,
} from '@arena/shared';
import { pathsOf, type Circle, type Paths } from './paths.ts';
import { AIMLESS, BOLD, BRAVE, reachOf, wants, worthCasting } from './tactics.ts';

/** Everything a client can send. */
export interface Hands {
  input(m: InputMessage): void;
  cast(m: CastMessage): void;
  pick(id: number): void;
  drink(): void;
}

/** Seconds until it takes in what it sees, longer than most people need, and between two decisions. */
const REACTION = 0.32;
const THINK = 0.2;
/** How far off it aims: the most a decision adds, in radians, and what stays of the last one. */
const SHAKE = 0.13;
const STEADY = 0.8;
/** Radians a second it turns its aim. */
const TURN = 8;
/** Monsters this close are fought. On the hunt it passes by more of them. */
const [ENGAGE, PASSING] = [9, 7];
/** What comes this close is fought although it is strong enough for now. */
const BRUSH = 3;
/** When it starts to look for players, in seconds after joining: its immortality is over then. */
const HUNT = [RULES.immortalSeconds + 15, RULES.immortalSeconds + 45];
/** Below these shares of its health it drinks, and runs from a fight if that helps. */
const [THIRSTY, WEAK] = [0.6, 0.35];
/** Seconds it runs at a stretch, and how long it then stands its ground. */
const [RUNS, STANDS] = [5, 12];
/** Seconds it stands around after a fight. */
const RESTS = [2, 5];
/** It runs from monsters that would need no more than this many rounds of blows. */
const BLOWS = 3.5;
/** It starts no big fight when its immortality is almost over. */
const LAST_MOMENTS = 8;
/** Seconds it tries to get to a thing on the ground. */
const PATIENCE = 12;
/** Seconds it takes for a level. When it is ahead of that it looks around instead of fighting more monsters, so a new player keeps up. */
const LEVEL_SECONDS = 50;
/** How long the breaks between its attacks are while no monster can hurt it. */
const LAZY = 0.9;
/** How well it sees what happens outdoors, in metres, and how long an empty camp stays empty. */
const OVERLOOKS = 13;
const EMPTY = RULES.monsterRespawnSeconds + 5;
const BOSS = CAMPS.find((c) => c.kind === 'boss')!;

/** Somebody to fight, where it was a moment ago. */
interface Foe extends Point {
  id: number;
  r: number;
  /** Null for a player. */
  kind: MonsterId | null;
  winding: boolean;
}
/** A part of the map worth a look now and then. */
interface Place extends Point {
  house: Building | null;
  weight: number;
  seenAt: number;
}
interface Danger extends Circle {
  until: number;
}

const apart = (a: Point, b: Point) => distance(a.x, a.z, b.x, b.z);
const towards = (from: Point, to: Point) => Math.atan2(to.x - from.x, to.z - from.z);
const ahead = (from: Point, a: number, d: number): Point => ({ x: from.x + Math.sin(a) * d, z: from.z + Math.cos(a) * d });

/**
 * Plays a character like a person at a screen would: it gets the snapshots its player would get, takes
 * them in a moment later, and answers with what a client can send. It knows the map, as every client does,
 * and nothing else: there is no way from here to the arena.
 */
export class Brain {
  private readonly map: GameMap;
  private readonly hands: Hands;
  private readonly random: () => number;
  private readonly paths: Paths;
  /** Seen, but not taken in yet. */
  private coming: Snapshot[] = [];
  private view!: Snapshot;
  /** The own body it feels at once. */
  private me!: SelfView;
  private time = 0;
  private bornAt = 0;
  private huntAt = 0;
  private thinkAt = 0;
  private q = 0;

  private places: Place[] = [];
  /** When each camp was last seen empty. */
  private emptyAt = CAMPS.map(() => -Infinity);
  private dangers: Danger[] = [];
  /** Where everybody in sight is going, metres a second. */
  private pace = new Map<number, Point>();
  /** Where a player went out of sight, and the hiding places around it. */
  private trail: Point[] = [];
  private trailUntil = 0;
  /** What it goes to pick up, and since when. Things it has given up on. */
  private thing = { id: 0, since: 0 };
  private left = new Set<number>();

  private foe: Foe | null = null;
  private errand: { place: Point; done: () => boolean; until: number; away?: boolean } | null = null;
  /** The way it walks, or a single spot. */
  private way: Point[] = [];
  /** Where that way leads, and how long it is good. */
  private goal: Point & { until: number } = { x: 0, z: 0, until: 0 };
  private squeezeUntil = 0;
  private attacking = false;
  /** Where it looks, and how far that is off right now. */
  private look = 0;
  private shake = 0;
  private side = 1;
  /** How close it lets somebody come before it steps back, when it fights from afar. */
  private nerve = 2;
  private sideUntil = 0;
  private burstUntil = 0;
  private castAt = 0;
  private pickAt = 0;
  private restUntil = 0;
  private runUntil = 0;
  private mark: Point & { at: number } = { x: 0, z: 0, at: 0 };
  private slip = { a: 0, until: 0 };

  constructor(map: GameMap, hands: Hands, random: () => number = Math.random) {
    this.map = map;
    this.hands = hands;
    this.random = random;
    this.paths = pathsOf(map);
  }

  /** The next snapshot of its player. */
  see(s: Snapshot) {
    if (!this.me) this.wake(s);
    this.me = s.me;
    this.time = s.t;
    this.coming.push(s);
  }

  /** One step: sends what a client would send in it. */
  step() {
    if (!this.me) return;
    this.time += STEP;
    while (this.coming.length && this.coming[0].t <= this.time - REACTION) this.takeIn(this.coming.shift()!);
    if (this.time >= this.thinkAt) {
      this.thinkAt = this.time + THINK * this.between(0.75, 1.25);
      this.think();
    }
    this.act();
  }

  private between(a: number, b: number) {
    return a + (b - a) * this.random();
  }

  private wake(s: Snapshot) {
    this.view = { ...s, players: [], monsters: [], loot: [], traps: [], exits: [], events: [], notices: [] };
    this.bornAt = s.t;
    this.huntAt = s.t + this.between(HUNT[0], HUNT[1]);
    this.look = s.me.a;
    this.thinkAt = s.t + this.between(0.5, 1.5);
    const step = 11;
    for (let x = -4; x <= 4; x++) {
      for (let z = -4; z <= 4; z++) {
        const at = settle(this.map, { x: x * step, z: z * step }, 1);
        if (apart(at, BOSS) < 12) continue;
        // Players are where there is something to win.
        const lively = CAMPS.some((c) => apart(c, at) < 8) || GATES.some((g) => apart(g, at) < 10);
        this.places.push({ ...at, house: null, weight: lively ? 1.5 : 1, seenAt: s.t });
      }
    }
    for (const b of this.map.buildings) this.places.push({ x: b.x, z: b.z, house: b, weight: 0.5, seenAt: -Infinity });
  }

  // ---- what it sees

  private takeIn(s: Snapshot) {
    const before = this.view;
    this.view = s;
    const passed = Math.max(STEP, s.t - before.t);
    const known = new Map([...before.players, ...before.monsters].map((u) => [u.id, u]));
    const pace = new Map<number, Point>();
    for (const u of [...s.players, ...s.monsters]) {
      const [old, was] = [known.get(u.id), this.pace.get(u.id) ?? { x: 0, z: 0 }];
      if (old) pace.set(u.id, { x: (was.x + (u.x - old.x) / passed) / 2, z: (was.z + (u.z - old.z) / passed) / 2 });
    }
    this.pace = pace;
    this.remember(s);
    this.fear(s);
    this.track(before, s);
  }

  /** What is where, for later. */
  private remember({ me, t, monsters }: Snapshot) {
    const house = buildingAt(this.map, me);
    for (const p of this.places) if (p.house ? p.house === house : apart(p, me) < OVERLOOKS) p.seenAt = t;
    CAMPS.forEach((c, i) => {
      if (apart(c, me) < OVERLOOKS) this.emptyAt[i] = monsters.some((m) => m.kind === c.kind && !m.ally && apart(m, c) < 9) ? -Infinity : t;
    });
  }

  /** What to stay out of. Now and then it does not notice. */
  private fear({ t, events }: Snapshot) {
    this.dangers = this.dangers.filter((d) => d.until > t);
    for (const e of events) {
      if (this.random() < 0.25) continue;
      if (e.e === 'warn') this.dangers.push({ x: e.x, z: e.z, r: e.r, until: t + e.lasts });
      else if (e.e === 'meteor') this.dangers.push({ x: e.x, z: e.z, r: EFFECTS.meteorBlast, until: t + e.lasts });
      else if (e.e === 'well') this.dangers.push({ x: e.x, z: e.z, r: EFFECTS.wellBlast + 1, until: t + e.lasts });
      else if (e.e === 'cloud' && e.what !== 'smoke') this.dangers.push({ x: e.x, z: e.z, r: e.r, until: t + e.lasts });
    }
  }

  /** Remembers where the player it was after went out of sight, and where one could hide there. */
  private track(before: Snapshot, s: Snapshot) {
    if (s.players.length) {
      this.trail = [];
      return;
    }
    const gone = before.players.find((p) => p.id === this.foe?.id);
    if (!gone || s.events.some((e) => e.e === 'die' && e.id === gone.id)) return;
    const hidden = [...this.map.buildings, ...this.map.thickets].filter((h) => apart(h, gone) < 7).sort((a, b) => apart(a, gone) - apart(b, gone));
    const last = this.pace.get(gone.id) ?? { x: 0, z: 0 };
    this.trail = [{ x: gone.x + last.x, z: gone.z + last.z }, ...hidden.slice(0, 2)].map(({ x, z }) => ({ x, z }));
    this.trailUntil = s.t + 15;
  }

  /** Where somebody should be by now, `later` seconds on top of the time it took to see it. */
  private guess(u: Point & { id: number }, later = 0): Point {
    const v = this.pace.get(u.id) ?? { x: 0, z: 0 };
    const seconds = this.time - this.view.t + later;
    return { x: u.x + v.x * seconds, z: u.z + v.z * seconds };
  }

  // ---- what it decides

  private think() {
    const { me, view, time } = this;
    this.shake = this.shake * STEADY + (this.random() - this.random()) * SHAKE;
    this.attacking = false;
    const health = me.health / me.maxHealth;
    const rival = this.rival();
    const prey = rival ?? this.prey(health);
    // Quiet for a moment after a fight, as people are. Not on the hunt.
    if (this.foe && !prey && !this.hunting) this.restUntil = time + this.between(RESTS[0], RESTS[1]);
    this.foe = prey;
    if (this.avoid()) return;
    if (health < THIRSTY && me.potions && !(me.flags & FLAG.mending) && !this.pressed(7)) {
      this.hands.drink();
      this.restUntil = time + POTION.seconds;
    }
    if (rival && health < WEAK && this.run(rival)) return;
    if (!rival && this.withdraw()) return;
    if (prey) return this.fight(prey, health);
    if (health < THIRSTY) this.useSkills(null, Infinity, health, false);
    if (this.collect()) return;
    // The charm heals whoever keeps out of trouble.
    if (health < 0.8 && me.immortalFor <= 0 && me.worn.includes('vigorCharm') && !this.pressed(MONSTERS.hound.notice)) return this.rest();
    if (time < this.restUntil && !(view.shown && this.hunting)) return this.rest();
    this.wander(health);
  }

  /** It looks for players once its own immortality is over. */
  private get hunting() {
    return this.time >= this.huntAt && this.me.immortalFor <= 0;
  }

  /** Whether it is strong enough for now. */
  private get ahead() {
    return this.me.level > 1 + (this.time - this.bornAt) / LEVEL_SECONDS;
  }

  /** Whether somebody dangerous is this close. */
  private pressed(within: number) {
    const { view, me } = this;
    return [...view.players, ...view.monsters.filter((m) => !m.ally)].some((u) => apart(u, me) < within && !walled(this.map, u, me));
  }

  /** The player to fight: the closest one that can be hurt, and rather the same as before. Nobody as long as it would lose its own immortality. */
  private rival(): Foe | null {
    const { me, view, foe } = this;
    if (me.immortalFor > 0) return null;
    const far = (p: Point & { id: number }) => apart(p, me) - (p.id === foe?.id ? 3 : 0);
    const [p] = view.players.filter((q) => !(q.flags & FLAG.immortal)).sort((a, b) => far(a) - far(b));
    return p ? { id: p.id, x: p.x, z: p.z, r: BODY, kind: null, winding: false } : null;
  }

  private dares(kind: MonsterId, health: number) {
    const { level, immortalFor } = this.me;
    return immortalFor > LAST_MOMENTS ? level >= BOLD[kind] : level - (health < THIRSTY ? 3 : 0) >= BRAVE[kind];
  }

  /** The monster to fight, if any. Weak, only what would catch up with it anyway. */
  private prey(health: number): Foe | null {
    const { me, view, foe } = this;
    const immortal = me.immortalFor > 0;
    const weak = health < WEAK && !immortal;
    const afar = reachOf(me) > 5;
    let [best, near]: [Foe | null, number] = [null, immortal && this.ahead ? BRUSH : this.hunting ? PASSING : ENGAGE];
    for (const m of view.monsters) {
      if (m.ally || m.small) continue;
      const fast = MONSTERS[m.kind].speed >= 4;
      // From afar the slow ones never get to it.
      const easy = afar && MONSTERS[m.kind].speed < 2 && m.kind !== 'boss';
      const d = apart(m, me) - (m.id === foe?.id ? 4 : 0) + (walled(this.map, m, me) ? 6 : 0);
      if (d >= near || (weak ? !easy && (!fast || d > 4) : !this.dares(m.kind, health) && (!fast || d > 3))) continue;
      near = d;
      best = { id: m.id, x: m.x, z: m.z, r: MONSTERS[m.kind].size, kind: m.kind, winding: m.pose === 'wind' };
    }
    return best;
  }

  /** Steps out of whatever is about to hurt. */
  private avoid() {
    const { me, view, time } = this;
    if (me.immortalFor > 0) return false;
    const circles: Circle[] = [
      ...this.dangers.filter((d) => d.until > time),
      ...view.monsters.flatMap((m) => (m.ally ? [] : m.small ? [{ x: m.x, z: m.z, r: SKILLS.walkingBomb.radius }]
        : m.pose === 'swell' ? [{ x: m.x, z: m.z, r: FX.bloaterBlast + BODY }] : m.kind === 'boss' ? [{ x: m.x, z: m.z, r: 9 }] : [])),
      ...view.traps.filter((t) => !t.mine).map((t) => ({ x: t.x, z: t.z, r: 1 })),
    ];
    const inside = (p: Point) => circles.some((c) => apart(c, p) < c.r + 0.3);
    if (!inside(me)) return false;
    for (const d of [1.5, 3, 4.5, 6, 8]) {
      const out = this.around(d).filter((p) => !inside(p));
      if (!out.length) continue;
      this.way = [out[Math.floor(this.random() * out.length)]];
      return true;
    }
    return false;
  }

  /** Spots it can walk to in a straight line, this far away. */
  private around(d: number) {
    const first = this.random() * Math.PI;
    return Array.from({ length: 16 }, (_, i) => ahead(this.me, first + (i * Math.PI) / 8, d)).filter((p) => this.paths.clear(this.me, p));
  }

  /** Runs from a lost fight when there is something to heal with, but not for long. */
  private run(from: Foe) {
    const { me, time } = this;
    const heals = me.potions > 0 || me.skills.some((id, i) => (id === 'mend' || id === 'vanish') && me.cooldowns[i] <= 0);
    if (time > this.runUntil + STANDS && heals) this.runUntil = time + RUNS;
    if (time > this.runUntil) return false;
    const at = this.guess(from);
    if (apart(at, me) > 14) return false;
    const spots = this.around(5);
    if (!spots.length) return false;
    this.way = [spots.reduce((a, b) => (apart(b, at) > apart(a, at) ? b : a))];
    this.useSkills(from, apart(at, me) - from.r, me.health / me.maxHealth, true);
    return true;
  }

  /** Leaves monsters behind when they would win: most are slower. Hounds do not count, nobody gets away from them. */
  private withdraw() {
    const { me, view, places } = this;
    if (me.immortalFor > 0) return false;
    const crowd = view.monsters.filter((m) => !m.ally && m.kind !== 'hound' && apart(m, me) < 7);
    if (crowd.reduce((sum, m) => sum + MONSTERS[m.kind].damage, 0) * BLOWS < me.health) return false;
    if (!this.errand?.away || this.errand.done()) {
      const middle = { x: crowd.reduce((sum, m) => sum + m.x, 0) / crowd.length, z: crowd.reduce((sum, m) => sum + m.z, 0) / crowd.length };
      const behind = places.filter((p) => !p.house && apart(p, me) > 12 && apart(p, middle) > apart(p, me) + 2);
      // In a corner it fights.
      if (!behind.length) return false;
      const calm = behind.filter((p) => this.calm(p));
      const place = (calm.length ? calm : behind).reduce((a, b) => (apart(b, me) < apart(a, me) ? b : a));
      this.errand = { place, away: true, done: () => apart(place, this.me) < 4, until: this.time + 45 };
    }
    this.travel(this.errand.place);
    return true;
  }

  /** Whether no camp that may be full is close to a spot. */
  private calm(p: Point) {
    return !CAMPS.some((c, i) => apart(c, p) < 11 && this.time - this.emptyAt[i] > EMPTY);
  }

  // ---- fighting

  private fight(foe: Foe, health: number) {
    const { me, time } = this;
    const at = this.guess(foe);
    const reach = reachOf(me);
    const gap = apart(me, at) - foe.r;
    const blocked = walled(this.map, me, at) !== undefined;
    this.errand = null;
    if (time >= this.sideUntil) {
      this.side = [-1, 1, 0][Math.floor(this.random() * 3)];
      this.nerve = this.between(0.8, 3.2);
      this.sideUntil = time + this.between(0.5, 1.5);
    }
    // Bursts with short breaks in between: nobody holds the button perfectly.
    if (time > this.burstUntil) this.burstUntil = time + this.between(1.3, 3);
    const breaks = this.burstUntil - time < (foe.kind && me.immortalFor > 0 ? LAZY : reach > 5 ? 0.7 : 0.3);
    if (blocked || gap > reach + 4) this.travel(at);
    else this.dance(foe, at, gap, reach, breaks);
    this.attacking = !blocked && !breaks && gap < reach - 0.1 && !this.wouldHitPlayer(at, reach);
    if (!blocked) this.useSkills(foe, gap, health, false);
  }

  /** While it is immortal it hits no player, not even by accident: that would end it. */
  private wouldHitPlayer(at: Point, reach: number) {
    const { me, view } = this;
    if (me.immortalFor <= 0) return false;
    const inLine = (p: Point) => apart(p, me) < reach + 3 && Math.abs(angleBetween(towards(me, p), towards(me, at))) < 0.5;
    return view.players.some((p) => apart(p, me) < 5 || apart(p, at) < 4 || inLine(p));
  }

  /** Keeps the distance its weapon likes, moves from side to side, and steps back from some of the blows and in the breaks. */
  private dance(foe: Foe, at: Point, gap: number, reach: number, breaks: boolean) {
    const { me } = this;
    const melee = reach < 5;
    // A bloater bursts when somebody is too close. A blow just reaches it from outside of that.
    const from = foe.kind === 'bloater' ? 1.5 : melee ? 0 : foe.kind ? 3.6 : this.nerve;
    const to = melee ? Math.max(from + 0.2, reach * 0.7) : Math.min(reach - 1.2, 7);
    const back = gap < from || (me.immortalFor <= 0 && ((breaks && melee && gap < 3) || (foe.winding && this.random() < 0.5)));
    const straight = back ? -1 : gap > to ? 1 : 0;
    const a = towards(me, at);
    for (const side of [this.side, -this.side, 0]) {
      if (!side && !straight) break;
      const spot = ahead(me, Math.atan2(Math.sin(a) * straight + Math.cos(a) * side * 0.8, Math.cos(a) * straight - Math.sin(a) * side * 0.8), 1.5);
      if (!this.paths.clear(me, spot)) continue;
      this.side = side;
      this.way = [spot];
      return;
    }
    if (straight > 0) this.travel(at);
    else this.way = [];
  }

  private useSkills(foe: Foe | null, gap: number, health: number, fleeing: boolean) {
    const { me, time, view } = this;
    const immortal = me.immortalFor > 0;
    if (time < this.castAt || (immortal && view.players.some((p) => apart(p, me) < 14))) return;
    const moment = { gap, health, fleeing, melee: reachOf(me) < 5, player: foe?.kind === null, tough: foe !== null && (foe.kind === null || foe.kind === 'elite') };
    // The strongest first.
    const slot = ([3, 2, 1, 0] as CastSlot[]).find((i) => {
      const id = me.skills[i];
      return id && me.cooldowns[i] <= 0 && !(immortal && AIMLESS.has(id)) && worthCasting(id, moment);
    });
    if (slot === undefined) return;
    const away = fleeing && me.skills[slot] === 'blink';
    const at = away || !foe ? this.way[0] ?? me : this.guess(foe, 0.25);
    const aim = ahead(me, towards(me, at) + this.shake, apart(me, at));
    this.hands.cast({ slot, ax: aim.x, az: aim.z });
    this.castAt = time + (foe?.kind && immortal ? this.between(3, 6) : this.between(0.7, 2));
  }

  // ---- everything else

  /** Fetches the closest thing it wants. */
  private collect() {
    const { me, view, time } = this;
    // Once on the way to a thing, it stays with it.
    const near = (l: Point & { id: number }) => (l.id === this.thing.id ? 0 : apart(l, me) + (walled(this.map, l, me) ? 6 : 0));
    const [thing] = view.loot
      .filter((l) => near(l) < 14 && !this.left.has(l.id) && apart(l, BOSS) > 12 && wants(me, l.ref))
      .sort((a, b) => near(a) - near(b));
    if (!thing) return false;
    if (thing.id !== this.thing.id) this.thing = { id: thing.id, since: time };
    // It lies where nobody can go, or somebody was faster.
    if (time - this.thing.since > PATIENCE) this.left.add(thing.id);
    if (apart(thing, me) > RULES.pickupRadius * 0.8 || walled(this.map, thing, me)) {
      this.travel(thing);
      this.pickAt = time + this.between(0.15, 0.5);
      return true;
    }
    this.way = [];
    if (time < this.pickAt) return true;
    this.pickAt = time + this.between(0.6, 1);
    this.hands.pick(thing.id);
    return true;
  }

  /** Stands a moment and looks around. */
  private rest() {
    this.way = [];
    if (this.random() < 0.1) this.look += this.between(-1, 1);
  }

  private wander(health: number) {
    const { me, view, time, trail } = this;
    if (trail.length && time < this.trailUntil) {
      if (apart(trail[0], me) < 1) trail.shift();
      if (trail.length) return this.travel(trail[0]);
    }
    if (this.hunting && view.shown && !view.shown.me) return this.travel(view.shown);
    if (!this.errand || this.errand.done() || time > this.errand.until) this.errand = this.nextErrand(health);
    this.travel(this.errand.place);
  }

  private errandTo(place: Point, done: () => boolean) {
    return { place, done, until: this.time + 45 };
  }

  /** Where to go next: a camp to fight in, a house to search, or, on the hunt, wherever it has not looked for the longest time. */
  private nextErrand(health: number) {
    const { me, view, time, places } = this;
    const visit = (p: Place) => this.errandTo(p, () => p.seenAt >= time);
    const hurt = health < THIRSTY && me.immortalFor <= 0;
    // Hurt or strong enough for now, it keeps away from monsters.
    const calm = (p: Point) => !(this.ahead || hurt) || this.calm(p);
    const [house] = places.filter((p) => p.house && p.seenAt === -Infinity && calm(p)).sort((a, b) => apart(a, me) - apart(b, me));
    // There may be a potion in it.
    if (house && (hurt || (!this.hunting && apart(house, me) < 20 && this.random() < 0.6))) return visit(house);
    if (!this.hunting && !this.ahead && !(hurt && health < WEAK)) {
      const camps = CAMPS.map((c, i) => ({ c, i, far: apart(c, me) + this.random() * 12 + (view.players.some((p) => apart(p, c) < 14) ? 30 : 0) }))
        .filter(({ c, i }) => this.dares(c.kind, health) && time - this.emptyAt[i] > EMPTY && apart(c, BOSS) > 5)
        .sort((a, b) => a.far - b.far);
      if (camps.length) return this.errandTo(camps[0].c, () => this.emptyAt[camps[0].i] >= time);
    }
    const stale = (p: Place) => (Math.min(600, time - p.seenAt) * p.weight * (calm(p) ? 1 : 0.15)) / (30 + apart(p, me));
    return visit(places.reduce((a, b) => (stale(b) > stale(a) ? b : a)));
  }

  /** Walks to a spot, around whatever is in the way, and around monsters that are too strong. */
  private travel(to: Point) {
    const { me, way, time } = this;
    if (time < this.squeezeUntil) return;
    if (apart(me, to) < 8 && this.paths.clear(me, to)) {
      this.way = [to];
      return;
    }
    if (way.length < 2 || time > this.goal.until || apart(this.goal, to) > 2) {
      const health = me.health / me.maxHealth;
      const passes = this.ahead || this.hunting || health < WEAK;
      const shun = CAMPS.filter((c, i) => time - this.emptyAt[i] > EMPTY && (passes || !this.dares(c.kind, health))).map((c) => ({ ...c, r: MONSTERS[c.kind].notice + 2 }));
      this.way = this.paths.find(me, to, shun);
      this.goal = { x: to.x, z: to.z, until: time + 8 };
      if (!this.way.length) {
        // Pushed in between two trees: it squeezes out the way it got in.
        this.way = [ahead(me, this.between(0, Math.PI * 2), 2)];
        this.squeezeUntil = time + 0.6;
      }
    }
    while (this.way.length > 1 && apart(me, this.way[1]) < 6 && this.paths.clear(me, this.way[1])) this.way.shift();
  }

  // ---- what its hands do

  private act() {
    const { me, way, foe, time } = this;
    if (way.length > 1 && apart(me, way[0]) < 0.4) way.shift();
    let go = way.length && apart(me, way[0]) > 0.15 ? towards(me, way[0]) : null;
    if (go === null) this.mark = { x: me.x, z: me.z, at: time };
    else go = this.unstick(go);
    // Whoever stands still in the open exit leaves the match, and it never does.
    if (go === null && GATES.some((g) => apart(g, me) < RULES.exitRadius + 0.8)) go = towards(me, { x: 0, z: 0 });
    const at = foe && this.guess(foe, foe.kind || reachOf(me) < 5 ? 0 : apart(foe, me) / 35);
    const wish = at ? towards(me, at) + this.shake : go ?? this.look;
    this.look += clamp(angleBetween(wish, this.look), -TURN * STEP, TURN * STEP);
    const aim = ahead(me, this.look, at ? Math.max(1, apart(me, at)) : 4);
    // It strikes once its aim is about right.
    const attack = this.attacking && Math.abs(angleBetween(wish, this.look)) < 0.35;
    this.hands.input({ q: ++this.q, mx: go === null ? 0 : Math.sin(go), mz: go === null ? 0 : Math.cos(go), ax: aim.x, az: aim.z, attack });
  }

  /** Something holds it up although it walks: a few steps to one side, then it looks for another way. */
  private unstick(go: number) {
    const { me, mark, slip, time } = this;
    if (time < slip.until) return slip.a;
    if (me.speed < 1 || apart(me, mark) > 0.6) this.mark = { x: me.x, z: me.z, at: time };
    else if (time - mark.at > 1) {
      this.mark = { x: me.x, z: me.z, at: time };
      this.slip = { a: go + this.between(1.2, 2.4) * (this.random() < 0.5 ? -1 : 1), until: time + 0.5 };
      this.way = [];
      this.errand = null;
    }
    return go;
  }
}
