import {
  EFFECTS, ITEM_EFFECTS, LAST, MONSTERS, PASSIVES, RULES, SKILLS, STEP, distance, leftAfter, pushFor, xpForNext, type DamageType,
} from '@arena/shared';
import type { Arena } from './arena.ts';
import { dropFrom } from './loot.ts';
import { monsterDied } from './monsters.ts';
import { guardOf, immortal, massive, pierceOf, placed, powerOf, steady, wears } from './stats.ts';
import type { DotKind, Player, Source, Unit } from './types.ts';

export interface Hit {
  type: DamageType;
  /** The player who gets the kill, or null for monsters and the world. */
  by: Source;
  /** The body that struck, for Thorn Mail. */
  from?: Unit | null;
  /** Direction of the blow, radians. */
  a?: number;
  /** Metres the target is knocked back. */
  push?: number;
  stun?: number;
  /** Seconds, and the share of the speed that goes. */
  slow?: number;
  slowBy?: number;
  root?: number;
  /** Damage over time does not count as being hit again. */
  dot?: boolean;
  basic?: boolean;
  /** Damage given back by Thorn Mail, which is not given back again. */
  returned?: boolean;
}

/** Attacking another player ends the attacker's immortality at once, even when the hit does nothing. */
function breakImmortality(arena: Arena, by: Player) {
  if (arena.time < by.immortalUntil) {
    by.immortalUntil = 0;
    by.notices.push({ n: 'immortalLost' });
  }
}

/** The one way anything gets hurt. Returns the damage that reached the health. */
export function hurt(arena: Arena, target: Unit, amount: number, hit: Hit): number {
  if (target.dead) return 0;
  const { by } = hit;
  if (target.kind === 'player' && by && by !== target) breakImmortality(arena, by);
  if (by) by.lastFight = arena.time;
  if (target.kind === 'player' && !hit.dot) arena.show(target);
  if (immortal(target, arena.time)) return 0;
  if (by && !hit.returned && !(hit.dot && by.cls === 'assassin')) amount *= placed(by, target);
  amount *= leftAfter(guardOf(target, hit.type, arena.time), by ? pierceOf(by, hit.type) : 0);
  if (target.kind === 'player') {
    target.lastFight = arena.time;
    if (!hit.dot) {
      if (!target.mendFirm) target.mendUntil = 0;
      target.drinkUntil = 0;
      target.leaving = 0;
    }
  }
  control(arena, target, hit);
  const dealt = amount;
  if (target.kind === 'player' && target.shield > 0 && arena.time < target.shieldUntil) {
    const taken = Math.min(target.shield, amount);
    target.shield -= taken;
    amount -= taken;
    if (target.shield <= 0) shieldGone(arena, target);
  }
  target.health -= amount;
  arena.emit(
    { e: 'hurt', id: target.id, amount: Math.max(1, Math.round(dealt)), a: hit.a ?? 0, mine: false },
    target,
    target.kind === 'player' ? target : null,
    [by, target.kind === 'player' ? target : null],
  );
  if (target.health <= 0) {
    target.health = 0;
    kill(arena, target, by);
  }
  if (target.kind === 'player') returnThorns(arena, target, dealt, hit);
  else if (!target.target && by) target.target = by;
  return amount;
}

function returnThorns(arena: Arena, wearer: Player, dealt: number, hit: Hit) {
  const attacker = hit.from;
  if (!wears(wearer, 'thornMail') || hit.returned || hit.dot || !attacker || attacker === wearer) return;
  if (distance(attacker.x, attacker.z, wearer.x, wearer.z) - attacker.r > ITEM_EFFECTS.thornRange) return;
  hurt(arena, attacker, dealt * ITEM_EFFECTS.thornShare, { type: 'physical', by: wearer, from: wearer, returned: true });
}

/** Knockback, stun and slow. Berserk ignores the last two, the boss is never moved or stunned. */
function control(arena: Arena, target: Unit, hit: Hit) {
  if (hit.push) shove(arena, target, hit.a ?? 0, hit.push);
  if (steady(target, arena.time) || massive(target)) return;
  if (hit.stun) target.stunUntil = Math.max(target.stunUntil, arena.time + hit.stun);
  if (hit.root) target.rootUntil = Math.max(target.rootUntil, arena.time + hit.root);
  if (hit.slow) slow(arena, target, hit.slowBy ?? EFFECTS.slow, hit.slow);
}

/** Moves somebody some metres. The immortal and the boss stay where they are. */
export function shove(arena: Arena, target: Unit, a: number, metres: number) {
  if (massive(target) || immortal(target, arena.time)) return;
  const v = pushFor(metres, STEP);
  target.vx += Math.sin(a) * v;
  target.vz += Math.cos(a) * v;
}

/** Of two at once the stronger one counts. */
export function slow(arena: Arena, target: Unit, by: number, seconds: number) {
  if (steady(target, arena.time) || massive(target) || immortal(target, arena.time)) return;
  target.slowBy = arena.time < target.slowUntil ? Math.max(target.slowBy, by) : by;
  target.slowUntil = Math.max(target.slowUntil, arena.time + seconds);
}

/** Every way a player gets health back. */
export function heal(arena: Arena, p: Player, amount: number) {
  p.health = Math.min(p.maxHealth, p.health + amount * (arena.time < p.witheredUntil ? LAST.withered : 1));
}

/** The shield broke or ran out. With the last upgrade its stones fly off. */
export function shieldGone(arena: Arena, p: Player) {
  p.shield = 0;
  const damage = p.shieldBurst;
  p.shieldBurst = 0;
  if (!damage) return;
  arena.after(0, () => {
    if (p.dead) return;
    const { radius } = SKILLS.stoneShield;
    arena.emit({ e: 'blast', what: 'stones', x: p.x, z: p.z, r: radius }, p, p);
    hurtArea(arena, p.x, p.z, radius, { type: 'physical', by: p, from: p, damage: powerOf(p, 'physical', arena.time) * damage, push: 0.6 });
  });
}

/** Burning and bleeding: `total` damage spread over `seconds`. A new one replaces the caster's old one. */
export function addDot(arena: Arena, target: Unit, kind: DotKind, type: DamageType, by: Source, total: number, seconds: number) {
  if (target.dead || immortal(target, arena.time)) return;
  target.dots = target.dots.filter((d) => d.kind !== kind || d.by !== by);
  target.dots.push({ kind, type, by, perSecond: total / seconds, until: arena.time + seconds, next: arena.time + DOT_STEP });
}
const DOT_STEP = 0.5;

export function tickDots(arena: Arena, u: Unit) {
  for (const d of [...u.dots]) {
    if (u.dead) return;
    if (arena.time + 1e-6 < d.next) continue;
    d.next += DOT_STEP;
    hurt(arena, u, d.perSecond * DOT_STEP, { type: d.type, by: d.by, dot: true });
  }
  u.dots = u.dots.filter((d) => d.next <= d.until + 1e-6);
}

function kill(arena: Arena, target: Unit, by: Source) {
  if (by && by.berserkGrows && arena.time < by.berserkUntil) by.berserkUntil += LAST.berserkSeconds;
  if (target.kind === 'monster') {
    monsterDied(arena, target);
    if (by && !by.dead && !target.owner) gainXp(arena, by, MONSTERS[target.type].xp);
    if (by && !target.owner) dropFrom(arena, target, by);
    return;
  }
  const killer = by && by !== target && !by.dead && arena.players.has(by.id) ? by : null;
  if (!killer) return arena.fall(target, 'fell');
  arena.ledger.kill(killer.code, target.code);
  arena.addMoney(killer, target.money);
  killer.notices.push({ n: 'killed', amount: target.money.toString() });
  arena.remove(target, 'killed');
}

export function gainXp(arena: Arena, p: Player, amount: number) {
  if (p.level >= RULES.maxLevel) return;
  p.xp += arena.time < p.bonusUntil ? amount * (1 + RULES.bonusXp) : amount;
  while (p.level < RULES.maxLevel && p.xp >= xpForNext(p.level)) {
    p.xp -= xpForNext(p.level);
    p.level++;
    arena.refresh(p);
    // Only the player learns about it: levels of others are hidden.
    arena.emit({ e: 'level', id: p.id }, p, p, [p, null]);
  }
  if (p.level >= RULES.maxLevel) p.xp = 0;
}

/** What a basic attack does on top of its damage: heal, bleed, and the jumping spark. */
export function basicHit(arena: Arena, p: Player, target: Unit, damage: number, hit: Omit<Hit, 'by'>) {
  const wasImmortal = immortal(target, arena.time);
  let ambush = 0;
  if (arena.time < p.ambushUntil) {
    ambush = powerOf(p, 'physical', arena.time) * SKILLS.vanish.damage;
    p.ambushUntil = 0;
  }
  const dealt = hurt(arena, target, damage + ambush, { ...hit, by: p, basic: true });
  if (wasImmortal || p.dead) return;
  if (p.cls === 'warrior') heal(arena, p, dealt * PASSIVES.bloodthirst);
  if (wears(p, 'houndFang')) addDot(arena, target, 'bleed', 'physical', p, damage * ITEM_EFFECTS.bleedShare, ITEM_EFFECTS.bleedSeconds);
  if (!wears(p, 'stormCore')) return;
  if (p.stormHits < ITEM_EFFECTS.stormHits) {
    p.stormHits++;
    return;
  }
  p.stormHits = 0;
  const near = arena
    .enemiesWithin(p, target.x, target.z, ITEM_EFFECTS.stormRange)
    .filter((u) => u !== target)
    .sort((a, b) => distance(a.x, a.z, target.x, target.z) - distance(b.x, b.z, target.x, target.z));
  for (const u of near.slice(0, ITEM_EFFECTS.stormTargets)) {
    arena.emit({ e: 'arc', x1: target.x, z1: target.z, x2: u.x, z2: u.z }, target, u.kind === 'player' ? u : null);
    hurt(arena, u, damage * ITEM_EFFECTS.stormShare, { type: 'magic', by: p });
  }
}

export interface Area extends Omit<Hit, 'by' | 'a'> {
  by: Source;
  damage: number;
  /** Share of a burn on top of the damage. */
  burn?: { total: number; seconds: number };
  /** Hit once per target across several calls. */
  once?: Set<number>;
}

/** Hits everything in a circle, pushed away from its middle. */
export function hurtArea(arena: Arena, x: number, z: number, r: number, area: Area) {
  const { damage, burn, once, ...hit } = area;
  for (const u of arena.enemiesWithin(area.by, x, z, r)) {
    if (once?.has(u.id)) continue;
    once?.add(u.id);
    hurt(arena, u, damage, { ...hit, a: Math.atan2(u.x - x, u.z - z) });
    if (burn) addDot(arena, u, 'burn', area.type, area.by, burn.total, burn.seconds);
  }
}
