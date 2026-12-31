import {
  CAMPS, LAST, MONSTERS, MONSTER_EFFECTS as FX, RULES, SKILLS, buildingAt, clamp, distance, move, settle, thicketAt, walled, wayTo, type MonsterId,
} from '@arena/shared';
import type { Arena } from './arena.ts';
import { spread } from './clouds.ts';
import { hurt, hurtArea } from './damage.ts';
import { monsterDamage, powerOf } from './stats.ts';
import type { Monster, Player, Unit } from './types.ts';

export interface Respawn {
  camp: number;
  type: MonsterId;
  at: number;
}

const CAMP_RADIUS = 3.5;
const SMALL = 0.62;

function spawn(arena: Arena, type: MonsterId, camp: number, at: { x: number; z: number }, extra: Partial<Monster> = {}): Monster {
  const def = MONSTERS[type];
  const spot = settle(arena.map, at, def.size);
  const m: Monster = {
    kind: 'monster', id: arena.id(), type, camp, homeX: spot.x, homeZ: spot.z, x: spot.x, z: spot.z, vx: 0, vz: 0,
    r: def.size, a: arena.random() * Math.PI * 2, health: def.health, maxHealth: def.health, dead: false, slowUntil: 0,
    slowBy: 0, stunUntil: 0, rootUntil: 0, cursedUntil: 0, witheredUntil: 0, dots: [], owner: null, share: 0, bomb: false, trail: 0, target: null, pose: 'idle', speed: 0, timer: 0,
    rest: 0.5 + arena.random(), side: arena.random() < 0.5 ? 1 : -1, charge: null, expires: Infinity,
    callAt: 0, spitAt: 0, ...extra,
  };
  arena.monsters.set(m.id, m);
  return m;
}

const campSpot = (arena: Arena, camp: number) => {
  const c = CAMPS[camp];
  const a = arena.random() * Math.PI * 2;
  const d = c.count > 1 ? 1 + arena.random() * CAMP_RADIUS : 0;
  return { x: c.x + Math.sin(a) * d, z: c.z + Math.cos(a) * d };
};

export function populate(arena: Arena) {
  CAMPS.forEach((c, i) => {
    for (let n = 0; n < c.count; n++) spawn(arena, c.kind, i, campSpot(arena, i));
  });
}

/** Dead monsters return to their camp, but never where a player could watch it happen. */
export function tickRespawns(arena: Arena) {
  arena.respawns = arena.respawns.filter((r) => {
    if (arena.time < r.at) return true;
    const spot = settle(arena.map, campSpot(arena, r.camp), MONSTERS[r.type].size);
    for (const p of arena.players.values()) {
      if (distance(p.x, p.z, spot.x, spot.z) <= RULES.sight + 1) {
        r.at = arena.time + 2;
        return true;
      }
    }
    spawn(arena, r.type, r.camp, spot);
    return false;
  });
}

/** A pet for a skill: a hound that bites, or a small bloater that walks off, bursts and may leave poison. */
export function summon(arena: Arena, owner: Player, type: 'hound' | 'bloater', share: number, seconds: number, a: number, trail = 0) {
  const bomb = type === 'bloater';
  const ahead = { x: owner.x + Math.sin(a) * 1.1, z: owner.z + Math.cos(a) * 1.1 };
  spawn(arena, type, -1, walled(arena.map, owner, ahead) ? owner : ahead, {
    owner, share, bomb, trail, a, expires: arena.time + seconds, r: bomb ? MONSTERS.bloater.size * SMALL : MONSTERS.hound.size, rest: 0.3,
  });
}

export function monsterDied(arena: Arena, m: Monster) {
  m.dead = true;
  m.pose = 'dead';
  arena.monsters.delete(m.id);
  arena.emit({ e: 'die', id: m.id, x: m.x, z: m.z }, m);
  if (m.owner) return;
  if (m.camp >= 0) {
    const wait = m.type === 'boss' ? RULES.bossRespawnSeconds : RULES.monsterRespawnSeconds;
    arena.respawns.push({ camp: m.camp, type: m.type, at: arena.time + wait });
  }
  if (m.type === 'boss') {
    const at = { x: m.x, z: m.z };
    arena.emit({ e: 'warn', ...at, r: FX.bossBlast, lasts: FX.bossBlastDelay }, at);
    arena.after(FX.bossBlastDelay, () => burst(arena, at, FX.bossBlast, FX.bossBlastDamage, null, 'boss'));
  }
}

/** A bloater goes off: hurts players and other monsters, and leaves poison unless it was a skill. */
function burst(arena: Arena, at: { x: number; z: number }, r: number, damage: number, owner: Player | null, what: 'bloater' | 'boss') {
  arena.emit({ e: 'blast', what, x: at.x, z: at.z, r }, at);
  if (owner) {
    hurtArea(arena, at.x, at.z, r, { type: 'magic', by: owner, damage, push: 1 });
    return;
  }
  for (const u of arena.units()) {
    if (distance(u.x, u.z, at.x, at.z) > r + u.r || walled(arena.map, at, u)) continue;
    hurt(arena, u, damage, { type: 'magic', by: null, a: Math.atan2(u.x - at.x, u.z - at.z), push: 1 });
  }
  spread(arena, 'poison', null, at, FX.cloudRadius, FX.cloudSeconds, FX.cloudDamage);
}

export function tickMonsters(arena: Arena, dt: number) {
  const all = [...arena.monsters.values()];
  for (const m of all) {
    if (m.dead) continue;
    if (arena.time >= m.expires) {
      expire(arena, m);
      continue;
    }
    const go = arena.time < m.stunUntil ? null : think(arena, m, dt);
    let speed = go?.speed ?? 0;
    if (arena.time < m.stunUntil) interrupt(m);
    if (arena.time < m.slowUntil) speed *= 1 - m.slowBy;
    if (arena.time < m.rootUntil) speed = 0;
    m.speed = speed;
    if (m.dead) continue;
    if (m.pose === 'idle' || m.pose === 'walk') m.pose = speed > 0.2 ? 'walk' : 'idle';
    const a = go?.a ?? 0;
    move(arena.map, m, Math.sin(a), Math.cos(a), speed, dt, m.r);
  }
  keepApart(all, dt);
}

function expire(arena: Arena, m: Monster) {
  if (m.bomb && m.owner) {
    const { radius } = SKILLS.walkingBomb;
    const { owner, trail } = m;
    monsterDied(arena, m);
    burst(arena, m, radius, monsterDamage(m, arena.time), owner, 'bloater');
    if (trail) spread(arena, 'poison', owner, m, radius, LAST.bombCloudSeconds, powerOf(owner, 'magic', arena.time) * trail);
  } else monsterDied(arena, m);
}

/** Being stunned breaks a wind-up. */
function interrupt(m: Monster) {
  if (m.pose === 'walk' || m.pose === 'dead') return;
  m.pose = 'idle';
  m.charge = null;
  m.rest = Math.max(m.rest, 0.6);
}

function keepApart(all: Monster[], dt: number) {
  for (let i = 0; i < all.length; i++) {
    for (let j = i + 1; j < all.length; j++) {
      const [f, g] = [all[i], all[j]];
      const dx = f.x - g.x;
      const dz = f.z - g.z;
      const need = (f.r + g.r) * 1.4;
      if (Math.abs(dx) > need || Math.abs(dz) > need || f.dead || g.dead) continue;
      const d = Math.hypot(dx, dz) || 0.1;
      if (d >= need) continue;
      const k = ((need - d) / d) * dt * 4;
      f.x += dx * k;
      f.z += dz * k;
      g.x -= dx * k;
      g.z -= dz * k;
    }
  }
}

/** Where a monster walks in this step. */
interface Go {
  a: number;
  speed: number;
}

/** Vanishing, smoke and tall grass hide from monsters too. A house does not once they are after somebody. */
const visible = (arena: Arena, m: Monster, u: Unit) => {
  if (u.kind === 'player' && arena.time >= u.shownUntil) {
    if (arena.time < u.vanishUntil) return false;
    const grass = thicketAt(arena.map, u);
    if (grass && grass !== thicketAt(arena.map, m)) return false;
  }
  const smoke = arena.inSmoke(u);
  return !smoke || distance(m.x, m.z, smoke.x, smoke.z) < smoke.r;
};

/** Where to walk next to reach a spot, through doors and around houses. */
const next = ({ map }: Arena, m: Monster, to: { x: number; z: number }) =>
  buildingAt(map, m) !== buildingAt(map, to) || walled(map, m, to) ? wayTo(map, m, to, m.r) : to;
const headingTo = (arena: Arena, m: Monster, to: { x: number; z: number }) => {
  const { x, z } = next(arena, m, to);
  return Math.atan2(x - m.x, z - m.z);
};

function findTarget(arena: Arena, m: Monster): Unit | null {
  const def = MONSTERS[m.type];
  const t = m.target;
  const gone = !t || t.dead || (t.kind === 'player' && !arena.players.has(t.id)) || !visible(arena, m, t);
  if (!gone && distance(m.x, m.z, t.x, t.z) < def.giveUp && (m.owner || distance(m.x, m.z, m.homeX, m.homeZ) < def.giveUp * 1.6)) return t;
  let best: Unit | null = null;
  let near = def.notice;
  for (const u of m.owner ? arena.enemies(m.owner) : arena.enemies(null)) {
    if (u === m) continue;
    const d = distance(m.x, m.z, u.x, u.z);
    if (d < near && visible(arena, m, u) && !walled(arena.map, m, u)) {
      near = d;
      best = u;
    }
  }
  m.target = best;
  return best;
}

function think(arena: Arena, m: Monster, dt: number): Go | null {
  const def = MONSTERS[m.type];
  m.timer -= dt;
  m.rest -= dt;
  if (m.bomb) return { a: m.a, speed: 2.2 };
  const t = findTarget(arena, m);
  const calm = m.pose === 'idle' || m.pose === 'walk';
  if (!t && calm) return goHome(arena, m, dt);
  const d = t ? distance(m.x, m.z, t.x, t.z) : Infinity;
  if (t && calm && (walled(arena.map, m, t) || (d > def.reach && next(arena, m, t) !== t))) {
    m.a = headingTo(arena, m, t);
    return { a: m.a, speed: def.speed };
  }
  const a = t ? Math.atan2(t.x - m.x, t.z - m.z) : m.a;
  if (m.type === 'hound') return hound(arena, m, t, d, a);
  if (m.type === 'bloater') return bloater(arena, m, d, a, def.speed);
  if (m.type === 'boss') return boss(arena, m, t, d, a);
  return zombie(arena, m, t, d, a);
}

function goHome(arena: Arena, m: Monster, dt: number): Go | null {
  m.health = Math.min(m.maxHealth, m.health + m.maxHealth * 0.1 * dt);
  if (m.owner) {
    const d = distance(m.x, m.z, m.owner.x, m.owner.z);
    m.a = headingTo(arena, m, m.owner);
    return d > 2 ? { a: m.a, speed: MONSTERS[m.type].speed } : null;
  }
  if (distance(m.x, m.z, m.homeX, m.homeZ) < 0.6) return null;
  m.a = headingTo(arena, m, { x: m.homeX, z: m.homeZ });
  return { a: m.a, speed: MONSTERS[m.type].speed * 0.7 };
}

const act = (arena: Arena, m: Monster, name: 'wind' | 'hit' | 'slam' | 'swell' | 'call') =>
  arena.emit({ e: 'act', id: m.id, act: name }, m);

/** Walks up, raises its arms, strikes. The elite is faster, hits harder and shoves. */
function zombie(arena: Arena, m: Monster, t: Unit | null, d: number, a: number): Go | null {
  const def = MONSTERS[m.type];
  const elite = m.type === 'elite';
  const reach = def.reach + (t?.r ?? 0);
  if (m.pose === 'wind') {
    if (t) m.a = a;
    if (m.timer > 0) return null;
    m.pose = 'idle';
    m.rest = 0.8 + arena.random() * 0.8;
    act(arena, m, 'hit');
    arena.after(0.13, () => {
      if (m.dead || !t || t.dead || distance(m.x, m.z, t.x, t.z) > reach + 0.5 || walled(arena.map, m, t)) return;
      hurt(arena, t, monsterDamage(m, arena.time), { type: 'physical', by: m.owner, from: m, a: m.a, push: elite ? 1.1 : 0.4 });
    });
    return null;
  }
  m.a = a;
  if (d > reach) return { a, speed: def.speed };
  if (m.rest <= 0) {
    m.pose = 'wind';
    m.timer = 0.5;
    act(arena, m, 'wind');
  }
  return null;
}

/** Walks up slowly, swells, bursts. */
function bloater(arena: Arena, m: Monster, d: number, a: number, speed: number): Go | null {
  if (m.pose === 'swell') {
    if (m.timer > 0) return null;
    monsterDied(arena, m);
    burst(arena, m, FX.bloaterBlast, MONSTERS.bloater.damage, null, 'bloater');
    return null;
  }
  m.a = a;
  if (d > MONSTERS.bloater.reach) return { a, speed };
  m.pose = 'swell';
  m.timer = FX.bloaterSwell;
  act(arena, m, 'swell');
  return null;
}

/** Circles its prey, then lunges and bites. */
function hound(arena: Arena, m: Monster, t: Unit | null, d: number, a: number): Go | null {
  const { speed, reach } = MONSTERS.hound;
  if (m.pose === 'charge' && m.charge) {
    const { charge } = m;
    m.a = charge.a;
    if (t && !charge.hit && d < 1 + t.r && !walled(arena.map, m, t)) {
      charge.hit = true;
      m.timer = Math.min(m.timer, 0.2);
      act(arena, m, 'hit');
      hurt(arena, t, monsterDamage(m, arena.time), { type: 'physical', by: m.owner, from: m, a: charge.a, push: 0.4 });
    }
    if (m.timer <= 0) {
      m.pose = 'idle';
      m.charge = null;
      m.side *= -1;
      m.rest = m.owner ? 0.5 : 1.2 + arena.random();
    }
    return { a: charge.a, speed: 10.5 };
  }
  if (m.pose === 'wind') {
    m.a = a;
    if (m.timer <= 0) {
      m.pose = 'charge';
      m.timer = 0.62;
      m.charge = { a, hit: false };
    }
    return null;
  }
  let go: Go;
  if (d > reach) go = { a, speed };
  else if (m.rest > 0) go = d < 2.2 ? { a: a + Math.PI - 0.9 * m.side, speed: 3.2 } : { a: a + m.side * (1.25 + (4.6 - d) * 0.22), speed: 3.4 };
  else {
    m.pose = 'wind';
    m.timer = m.owner ? 0.25 : 0.42;
    m.a = a;
    act(arena, m, 'wind');
    return null;
  }
  m.a = go.a;
  return go;
}

/** Slams the ground, spits poison where its target stands, and calls zombies. */
function boss(arena: Arena, m: Monster, t: Unit | null, d: number, a: number): Go | null {
  const { speed, reach, damage } = MONSTERS.boss;
  if (m.pose === 'wind') {
    if (m.timer > 0) return null;
    m.pose = 'idle';
    m.rest = 1.6;
    act(arena, m, 'slam');
    arena.emit({ e: 'blast', what: 'slam', x: m.x, z: m.z, r: FX.bossSlam }, m);
    for (const u of arena.enemiesWithin(null, m.x, m.z, FX.bossSlam)) {
      hurt(arena, u, damage, { type: 'physical', by: null, from: m, a: Math.atan2(u.x - m.x, u.z - m.z), push: 1.5, stun: FX.bossStun });
    }
    return null;
  }
  m.a = a;
  if (!t) return null;
  if (arena.time >= m.callAt && m.health < m.maxHealth * 0.8) {
    m.callAt = arena.time + 22;
    act(arena, m, 'call');
    for (let i = 0; i < FX.bossCalls; i++) {
      const at = m.a + ((i - 1) * Math.PI) / 2.5;
      spawn(arena, 'zombie', -1, { x: m.x + Math.sin(at) * 2.6, z: m.z + Math.cos(at) * 2.6 }, { target: t, expires: arena.time + 60 });
    }
  }
  if (arena.time >= m.spitAt && d < 10) {
    m.spitAt = arena.time + 7;
    const at = { x: t.x, z: t.z };
    arena.emit({ e: 'warn', ...at, r: 2.6, lasts: 0.8 }, at);
    arena.after(0.8, () => spread(arena, 'poison', null, at, 2.6, 4, FX.cloudDamage));
  }
  if (d > reach) return { a, speed };
  if (m.rest <= 0) {
    m.pose = 'wind';
    m.timer = 0.9;
    act(arena, m, 'wind');
    arena.emit({ e: 'warn', x: m.x, z: m.z, r: FX.bossSlam, lasts: 0.9 }, m);
  }
  return null;
}

/** How hurt a unit looks, 0 to 3. */
export const woundOf = (u: Unit) => {
  const share = clamp(u.health / u.maxHealth);
  return share > 0.95 ? 0 : share > 0.65 ? 1 : share > 0.33 ? 2 : 3;
};
