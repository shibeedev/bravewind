import {
  EFFECTS, FLAG, GATES, RULES, distance, gunOf, xpForNext, type GameEvent, type LootView, type MonsterView, type PlayerView, type SelfView,
  type Snapshot, type TrapView,
} from '@arena/shared';
import type { Arena } from './arena.ts';
import { woundOf } from './monsters.ts';
import { richest } from './reveal.ts';
import { cooldownOf } from './casting.ts';
import { speedOf, statsOf } from './stats.ts';
import type { Monster, Player, SeenEvent, Unit } from './types.ts';

const cm = (v: number) => Math.round(v * 100) / 100;

function flagsOf(u: Unit, time: number) {
  let f = 0;
  if (time < u.slowUntil) f |= FLAG.slowed;
  if (time < u.stunUntil) f |= FLAG.stunned;
  if (u.dots.some((d) => d.kind === 'burn')) f |= FLAG.burning;
  if (time < u.cursedUntil) f |= FLAG.cursed;
  if (time < u.rootUntil) f |= FLAG.rooted;
  if (u.kind === 'monster') return f;
  if (time < u.hasteUntil) f |= FLAG.hasted;
  if (u.blades) f |= FLAG.blades | (u.blades.more ? FLAG.moreBlades : 0);
  if (time < u.vanishUntil) f |= FLAG.vanished;
  if (u.shield > 0) f |= FLAG.shield;
  if (time < u.berserkUntil) f |= FLAG.berserk;
  if (time < u.immortalUntil) f |= FLAG.immortal;
  if (time < u.mendUntil || time < u.drinkUntil) f |= FLAG.mending;
  if (u.loadedAt) f |= FLAG.reloading;
  if (u.leaving > 0) f |= FLAG.leaving;
  return f;
}

/** Another player as seen from nearby: name, looks, gear and wounds, but neither money nor level. */
const playerView = (p: Player, time: number): PlayerView => ({
  id: p.id, name: p.name, cls: p.cls, look: p.look, x: cm(p.x), z: cm(p.z), a: cm(p.a), run: p.running, worn: p.worn, wound: woundOf(p),
  flags: flagsOf(p, time),
});

const monsterView = (m: Monster, viewer: Player, time: number): MonsterView => ({
  id: m.id, kind: m.type, x: cm(m.x), z: cm(m.z), a: cm(m.a), speed: cm(m.speed), pose: m.pose, wound: woundOf(m),
  flags: flagsOf(m, time), ally: m.owner === viewer, small: m.bomb,
});

/** Far from every house and patch of grass. */
const OUTSIDE = { x: 1e6, z: 1e6 };

function selfView(arena: Arena, p: Player): SelfView {
  const { time } = arena;
  const skills = arena.skillsOf(p) as SelfView['skills'];
  const each = <T>(f: (i: number) => T) => [f(0), f(1), f(2), f(3)] as [T, T, T, T];
  return {
    id: p.id, x: p.x, z: p.z, vx: p.vx, vz: p.vz, a: cm(p.a), speed: speedOf(p, time), health: Math.ceil(p.health),
    maxHealth: p.maxHealth, shield: Math.ceil(p.shield), level: p.level, xp: Math.floor(p.xp), xpNext: xpForNext(p.level),
    money: p.money.toString(), worn: p.worn, skills, upgrades: p.upgrades, stats: statsOf(p, time), cooldowns: each((i) => cm(Math.max(0, p.ready[i] - time))),
    full: each((i) => (skills[i] ? cm(cooldownOf(p, skills[i], p.upgrades[i])) : 0)), flags: flagsOf(p, time),
    immortalFor: cm(Math.max(0, p.immortalUntil - time)), bonusFor: cm(Math.max(0, p.bonusUntil - time)),
    leaving: p.leaving > 0 ? cm(p.leaving) : -1, potions: p.potions,
    gun: gunOf(p.worn) && { ammo: p.ammo, loading: p.loadedAt ? cm(Math.max(0.01, p.loadedAt - time)) : 0 },
    hidden: arena.hides(p, OUTSIDE),
  };
}

/** The amount of a hit is only for the two players involved: it would tell others about levels. */
function eventFor(viewer: Player, seen: SeenEvent): GameEvent {
  const { event } = seen;
  if (event.e !== 'hurt') return event;
  const reads = seen.readers?.includes(viewer) ?? false;
  return { ...event, amount: reads ? event.amount : 0, mine: seen.readers?.[0] === viewer };
}

function sees(arena: Arena, viewer: Player, seen: SeenEvent) {
  if (seen.who === viewer) return true;
  // A level belongs to its player alone.
  if (seen.event.e === 'level') return false;
  // What a player in plain sight does is seen too, even in the door of a house.
  if (seen.who && !seen.who.dead) return arena.seesPlayer(viewer, seen.who) && arena.inView(viewer, seen);
  return arena.sees(viewer, seen);
}

/**
 * Everything one player may know right now, and nothing else. Money and level of others are never
 * in here, and neither is the position of anyone out of sight, except the one player who is shown.
 */
export function snapshotFor(arena: Arena, viewer: Player): Snapshot {
  const { time } = arena;
  const shown = richest(arena);
  const near = (u: { x: number; z: number }) => arena.sees(viewer, u);
  const loot: LootView[] = [...arena.loot.values()].filter(near).map((l) => ({ id: l.id, ref: l.ref, x: cm(l.x), z: cm(l.z) }));
  const snapshot: Snapshot = {
    t: cm(time),
    ack: viewer.ack,
    me: selfView(arena, viewer),
    people: arena.players.size,
    players: [...arena.players.values()].filter((p) => p !== viewer && arena.seesPlayer(viewer, p)).map((p) => playerView(p, time)),
    monsters: [...arena.monsters.values()].filter(near).map((m) => monsterView(m, viewer, time)),
    loot,
    traps: arena.traps.filter((t) => (t.by === viewer || distance(t.x, t.z, viewer.x, viewer.z) <= EFFECTS.trapSeen) && near(t))
      .map((t): TrapView => ({ id: t.id, x: cm(t.x), z: cm(t.z), mine: t.by === viewer })),
    shown: shown && { x: cm(shown.x), z: cm(shown.z), level: shown.level, me: shown === viewer },
    exits: GATES.flatMap((g, i) =>
      distance(g.x, g.z, viewer.x, viewer.z) <= RULES.sight
        ? [{ i, open: i === arena.exit.open, left: cm(arena.exit.until - time) }]
        : [],
    ),
    events: arena.events.filter((e) => sees(arena, viewer, e)).map((e) => eventFor(viewer, e)),
    notices: viewer.notices,
  };
  viewer.notices = [];
  return snapshot;
}

/** One snapshot for every player, then the events are used up. */
export function snapshots(arena: Arena): [Player, Snapshot][] {
  const all = [...arena.players.values()].map((p): [Player, Snapshot] => [p, snapshotFor(arena, p)]);
  arena.events = [];
  return all;
}
