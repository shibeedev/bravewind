import {
  BODY, CLASSES, EFFECTS, GATES, ITEM_EFFECTS, MAP, POTION, RULES, SKILLS, STEP, buildingAt, distance, move, thicketAt, walled, type CastMessage, type ClassId,
  type GameEvent, type GameMap, type InputMessage, type Look, type LootRef, type SkillId,
} from '@arena/shared';
import { strike, tickGun } from './attacks.ts';
import { cast, runDash, tickBlades, tickTraps } from './casting.ts';
import { tickClouds } from './clouds.ts';
import { heal, shieldGone, tickDots } from './damage.ts';
import { tickExits } from './exits.ts';
import { drink, dropLoot, pick, stock } from './loot.ts';
import { populate, tickMonsters, tickRespawns, type Respawn } from './monsters.ts';
import { tickShots } from './shots.ts';
import { maxHealth, speedOf, wears } from './stats.ts';
import type { Cloud, Leave, Ledger, Loot, Monster, Player, SeenEvent, Shot, Source, Trap, Unit } from './types.ts';

export interface ArenaOptions {
  stake: bigint;
  ledger: Ledger;
  /** A player is out. Called after the money has moved. */
  onLeave: (p: Player, how: Leave, held: bigint) => void;
  random?: () => number;
  map?: GameMap;
}

const MAX_ALLOWANCE = 12;
const MAX_QUEUE = 24;

/** One match. Knows nothing about connections or the chain, so it can be tested on its own. */
export class Arena {
  time = 0;
  readonly map: GameMap;
  readonly players = new Map<number, Player>();
  readonly monsters = new Map<number, Monster>();
  readonly loot = new Map<number, Loot>();
  shots: Shot[] = [];
  clouds: Cloud[] = [];
  traps: Trap[] = [];
  respawns: Respawn[] = [];
  events: SeenEvent[] = [];
  /** The open exit, and when the next one opens. */
  exit = { open: 0, until: RULES.exitRotateSeconds as number };
  readonly random: () => number;
  readonly ledger: Ledger;
  readonly stake: bigint;
  private readonly onLeave: ArenaOptions['onLeave'];
  private timers: { at: number; run: () => void }[] = [];
  private lastId = 0;

  constructor(options: ArenaOptions) {
    this.map = options.map ?? MAP;
    this.stake = options.stake;
    this.ledger = options.ledger;
    this.onLeave = options.onLeave;
    this.random = options.random ?? Math.random;
    this.exit.open = Math.floor(this.random() * GATES.length);
    populate(this);
    stock(this);
  }

  id() {
    return ++this.lastId;
  }

  /** Runs something later in match time. */
  after(seconds: number, run: () => void) {
    this.timers.push({ at: this.time + seconds, run });
  }

  /** `who` is the player this event would give away. */
  emit(event: GameEvent, at: { x: number; z: number }, who: Player | null = null, readers?: SeenEvent['readers']) {
    this.events.push({ event, x: at.x, z: at.z, who, readers });
  }

  notifyAll(notice: Player['notices'][number]) {
    for (const p of this.players.values()) p.notices.push(notice);
  }

  units(): Unit[] {
    return [...this.players.values(), ...this.monsters.values()].filter((u) => !u.dead);
  }

  /** Everything `by` can hurt. A null source, a monster, only hurts players and pets. */
  enemies(by: Source): Unit[] {
    return this.units().filter((u) =>
      by ? u !== by && !(u.kind === 'monster' && u.owner === by) : u.kind === 'player' || u.owner !== null,
    );
  }

  /** Everything in a circle that no wall protects from its middle. */
  enemiesWithin(by: Source, x: number, z: number, r: number) {
    return this.enemies(by).filter((u) => distance(u.x, u.z, x, z) <= r + u.r && !walled(this.map, { x, z }, u));
  }

  inSmoke(u: { x: number; z: number }) {
    return this.clouds.find((c) => c.what === 'smoke' && distance(u.x, u.z, c.x, c.z) < c.r);
  }

  /** A player who attacks or gets hit is seen for a moment, wherever it hides. */
  show(p: Player) {
    p.shownUntil = this.time + RULES.shownSeconds;
  }

  /** An own attack or skill gives a player away and ends its vanishing. */
  reveal(p: Player) {
    p.vanishUntil = Math.min(p.vanishUntil, this.time);
    p.ambushUntil = Math.min(p.ambushUntil, this.time + EFFECTS.ambushSeconds);
    this.show(p);
  }

  /** Whether a player hides from somebody at this spot: vanished, in a house or in tall grass. */
  hides(p: Player, from: { x: number; z: number }) {
    if (this.time < p.shownUntil) return false;
    if (this.time < p.vanishUntil) return true;
    const house = buildingAt(this.map, p);
    const grass = thicketAt(this.map, p);
    return (house !== undefined && house !== buildingAt(this.map, from)) || (grass !== undefined && grass !== thicketAt(this.map, from));
  }

  /** Whether `viewer` sees something at this spot: in range, not in smoke and not in a house it is not in itself. */
  sees(viewer: { x: number; z: number }, spot: { x: number; z: number }) {
    if (!this.inView(viewer, spot)) return false;
    const house = buildingAt(this.map, spot);
    return !house || house === buildingAt(this.map, viewer);
  }

  seesPlayer(viewer: { x: number; z: number }, p: Player) {
    return this.inView(viewer, p) && !this.hides(p, viewer);
  }

  inView(viewer: { x: number; z: number }, spot: { x: number; z: number }) {
    if (distance(viewer.x, viewer.z, spot.x, spot.z) > RULES.sight) return false;
    return !this.clouds.some(
      (c) => c.what === 'smoke' && distance(spot.x, spot.z, c.x, c.z) < c.r && distance(viewer.x, viewer.z, c.x, c.z) >= c.r,
    );
  }

  join(code: string, cls: ClassId, name: string, look: Look): Player {
    const spot = this.freeSpawn();
    const p: Player = {
      kind: 'player', id: this.id(), code, cls, name, look, r: BODY, x: spot.x, z: spot.z, vx: 0, vz: 0, a: 0,
      health: CLASSES[cls].health, maxHealth: CLASSES[cls].health, dead: false, slowUntil: 0, slowBy: 0, stunUntil: 0, dots: [],
      rootUntil: 0, cursedUntil: 0, witheredUntil: 0, upgrades: [0, 0, 0, 0], shieldBurst: 0, mendGain: 1, mendFirm: false, berserkGrows: false,
      hasteUntil: 0, hasteRuns: false, vanishUntil: 0, ambushUntil: 0, blades: null, again: null,
      joinedAt: this.time, level: 1, xp: 0, money: this.stake, moneySince: this.time, worn: [null, null, null],
      found: [null, null], ultimate: null, ready: [0, 0, 0, 0], inputs: [], ack: 0, allowance: MAX_ALLOWANCE,
      aim: { x: spot.x, z: spot.z + 1 }, running: false, connected: true, awaySince: 0,
      immortalUntil: this.time + RULES.immortalSeconds, bonusUntil: this.time + RULES.bonusXpSeconds, shield: 0,
      shieldUntil: 0, mendUntil: 0, berserkUntil: 0, busyUntil: 0, lockUntil: 0, attackAt: 0, chain: 0, chainUntil: 0,
      stormHits: 0, lastFight: -Infinity, dash: null, leaving: 0,
      stood: { x: spot.x, z: spot.z }, noticeAt: -Infinity, warnedAt: -Infinity, notices: [], potions: 0, drinkUntil: 0, ammo: 0,
      loadedAt: 0, shotAt: -Infinity, burst: 0, firingUntil: 0, shownUntil: 0,
    };
    this.players.set(p.id, p);
    return p;
  }

  /** The spawn farthest from every other player. */
  private freeSpawn() {
    const others = [...this.players.values()];
    const spots = this.map.spawns.map((s) => ({
      s,
      d: Math.min(200, ...others.map((o) => distance(o.x, o.z, s.x, s.z))) + this.random() * 6,
    }));
    return spots.reduce((a, b) => (b.d > a.d ? b : a)).s;
  }

  disconnect(p: Player) {
    p.connected = false;
    p.awaySince = this.time;
    p.inputs = [];
    p.running = false;
  }

  reconnect(p: Player) {
    p.connected = true;
    p.ack = 0;
    p.inputs = [];
  }

  input(p: Player, m: InputMessage) {
    if (p.connected && !p.dead && p.inputs.length < MAX_QUEUE) p.inputs.push(m);
  }

  cast(p: Player, m: CastMessage) {
    if (p.connected && !p.dead) cast(this, p, m);
  }

  pick(p: Player, id: number) {
    if (p.connected && !p.dead) pick(this, p, id);
  }

  drink(p: Player) {
    if (p.connected && !p.dead) drink(this, p);
  }

  skillsOf(p: Player): [SkillId, ...(SkillId | null)[]] {
    return [CLASSES[p.cls].active, p.found[0], p.found[1], p.ultimate];
  }

  /** Takes a player out of the match. The money must already be on its way. */
  remove(p: Player, how: Leave) {
    const held = p.money;
    p.dead = true;
    p.money = 0n;
    this.players.delete(p.id);
    for (const m of this.monsters.values()) {
      if (m.owner !== p) continue;
      m.dead = true;
      this.monsters.delete(m.id);
    }
    if (how !== 'extracted' && how !== 'late') {
      const gear: LootRef[] = p.worn.filter((i) => i !== null).map((id) => ({ kind: 'item', id }));
      for (let i = 0; i < p.potions; i++) gear.push({ kind: 'potion' });
      if (gear.length) dropLoot(this, { kind: 'chest' }, p, { inside: gear });
      this.emit({ e: 'die', id: p.id, x: p.x, z: p.z }, p);
    }
    this.onLeave(p, how, held);
  }

  /** Death without a killer: the money stays on the ground. */
  fall(p: Player, how: 'fell' | 'disconnected') {
    this.ledger.fall(p.code);
    dropLoot(this, { kind: 'money' }, p, { from: p.code, amount: p.money });
    this.remove(p, how);
  }

  addMoney(p: Player, amount: bigint) {
    p.money += amount;
    p.moneySince = this.time;
  }

  tick(dt = STEP) {
    this.time += dt;
    const due = this.timers.filter((t) => t.at <= this.time);
    this.timers = this.timers.filter((t) => t.at > this.time);
    for (const t of due) t.run();
    for (const p of [...this.players.values()]) this.tickPlayer(p, dt);
    tickMonsters(this, dt);
    tickShots(this, dt);
    tickClouds(this);
    tickTraps(this);
    for (const u of this.units()) tickDots(this, u);
    tickExits(this, dt);
    tickRespawns(this);
    for (const l of this.loot.values()) if (l.expires <= this.time) this.loot.delete(l.id);
  }

  private tickPlayer(p: Player, dt: number) {
    const from = { x: p.x, z: p.z };
    p.allowance = Math.min(MAX_ALLOWANCE, p.allowance + 1);
    // One input per step. A second one only to catch up after a hiccup of the network.
    const turns = p.inputs.length > 4 ? 2 : 1;
    let stepped = false;
    for (let i = 0; i < turns; i++) {
      const m = p.inputs.shift();
      if (!m) break;
      p.ack = m.q;
      if (p.allowance < 1) continue;
      p.allowance--;
      stepped = true;
      this.steer(p, m, dt);
    }
    if (!stepped) {
      p.running = false;
      move(this.map, p, 0, 0, 0, dt);
    }
    if (p.dash) runDash(this, p);
    tickGun(this, p);
    if (p.blades) tickBlades(this, p);
    if (p.shield > 0 && this.time >= p.shieldUntil) shieldGone(this, p);
    if (p.again && this.time >= p.again.until) {
      p.ready[p.again.slot] = p.again.ready;
      p.again = null;
    }
    this.heal(p, dt);
    if (!p.connected && this.time - p.awaySince >= RULES.reconnectSeconds) {
      this.fall(p, 'disconnected');
      return;
    }
    if (distance(p.x, p.z, from.x, from.z) > 0.02) p.leaving = 0;
  }

  private steer(p: Player, m: InputMessage, dt: number) {
    const speed = speedOf(p, this.time);
    p.running = (m.mx !== 0 || m.mz !== 0) && speed > 0;
    p.aim = { x: m.ax, z: m.az };
    move(this.map, p, m.mx, m.mz, speed, dt);
    if (p.running && this.time >= Math.max(p.busyUntil, p.firingUntil)) p.a = Math.atan2(m.mx, m.mz);
    else if (!p.running && this.time >= p.stunUntil) p.a = Math.atan2(m.ax - p.x, m.az - p.z);
    if (m.attack) strike(this, p);
  }

  private heal(p: Player, dt: number) {
    let amount = 0;
    if (this.time < p.mendUntil) amount += (p.maxHealth * EFFECTS.mendShare * p.mendGain * dt) / SKILLS.mend.lasts;
    if (this.time < p.drinkUntil) amount += (p.maxHealth * POTION.share * dt) / POTION.seconds;
    if (wears(p, 'vigorCharm') && this.time - p.lastFight >= ITEM_EFFECTS.vigorAfter) amount += p.maxHealth * ITEM_EFFECTS.vigorShare * dt;
    if (amount) heal(this, p, amount);
  }

  /** Full health changed. The share that is left stays, so changing gear heals nobody. */
  refresh(p: Player) {
    const share = p.health / p.maxHealth;
    p.maxHealth = maxHealth(p);
    p.health = p.maxHealth * share;
  }
}
