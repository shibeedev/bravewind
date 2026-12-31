import {
  CLASSES, EFFECTS, GUNS, GUN_RULES, HEAVY, ITEM_EFFECTS, LAST, MONSTERS, PASSIVES, RULES, angleBetween, distance, gunOf, heavyOf,
  type DamageType, type GunId, type ItemId, type Stats,
} from '@arena/shared';
import type { Monster, Player, Unit } from './types.ts';

export const wears = (p: Player, item: ItemId) => p.worn.includes(item);
const growth = (level: number) => 1 + RULES.growthPerLevel * (level - 1);

export const maxHealth = (p: Player) =>
  Math.round(CLASSES[p.cls].health * growth(p.level) * (wears(p, 'bloodCharm') ? 1 + ITEM_EFFECTS.bloodHealth : 1));

const force = (p: Player, time: number) => growth(p.level) * (time < p.berserkUntil ? 1 + EFFECTS.berserkDamage : 1);
/** The physical or magic damage of a player: the 100% its skills of that kind are measured in. */
export const powerOf = (p: Player, type: DamageType, time: number) => CLASSES[p.cls].stats[type] * force(p, time);

/** One basic attack with whatever is in the hand. Weapons that replace it hurt the same in every hand. */
export function blowOf(p: Player, time: number): { damage: number; type: DamageType } {
  const heavy = heavyOf(p.worn);
  if (heavy) return { damage: HEAVY[heavy].damage * force(p, time), type: 'physical' };
  const type = CLASSES[p.cls].attack;
  return { damage: powerOf(p, type, time) * (wears(p, 'forgedSteel') ? 1 + ITEM_EFFECTS.steelDamage : 1), type };
}
export const bulletOf = (p: Player, gun: GunId, time: number) => GUNS[gun].damage * force(p, time);

/** How much faster than usual the basic attacks come. */
export const hasteOf = (p: Player, time: number) =>
  1 + (wears(p, 'frenzyCharm') ? ITEM_EFFECTS.frenzySpeed : 0) + (time < p.hasteUntil ? EFFECTS.haste : 0);

/** Armor or resistance of anybody, less a curse. */
export function guardOf(u: Unit, type: DamageType, time: number) {
  const name = type === 'physical' ? 'armor' : 'resist';
  let guard: number = u.kind === 'monster' ? MONSTERS[u.type][name] : CLASSES[u.cls].stats[name];
  if (u.kind === 'player') {
    if (name === 'armor' && wears(u, 'leatherCoat')) guard += ITEM_EFFECTS.leatherArmor;
    if (name === 'resist' && wears(u, 'runedCoat')) guard += ITEM_EFFECTS.runedResist;
  }
  return Math.max(0, guard - (time < u.cursedUntil ? EFFECTS.curseGuard : 0));
}
export const pierceOf = (p: Player, type: DamageType) =>
  CLASSES[p.cls].stats[type === 'physical' ? 'armorPierce' : 'resistPierce'] + (wears(p, 'piercingCharm') ? ITEM_EFFECTS.piercing : 0);

/** What the player itself may read about its fighter. */
export function statsOf(p: Player, time: number): Stats {
  const gun = gunOf(p.worn);
  const heavy = heavyOf(p.worn);
  const speed = gun ? 1 / GUNS[gun].pace : heavy ? 1 / HEAVY[heavy].pace : CLASSES[p.cls].stats.speed;
  return {
    physical: powerOf(p, 'physical', time), magic: powerOf(p, 'magic', time), armor: guardOf(p, 'physical', time), resist: guardOf(p, 'magic', time),
    armorPierce: pierceOf(p, 'physical'), resistPierce: pierceOf(p, 'magic'), speed: speed * hasteOf(p, time),
  };
}

export const cooldownFactor = (p: Player) => (wears(p, 'swiftCharm') ? 1 - ITEM_EFFECTS.swiftCut : 1);

export function speedOf(p: Player, time: number) {
  if (time < p.stunUntil || time < p.rootUntil) return 0;
  let speed: number = RULES.runSpeed;
  if (wears(p, 'windCloak')) speed *= 1 + ITEM_EFFECTS.cloakSpeed;
  if (time < p.berserkUntil) speed *= 1 + EFFECTS.berserkSpeed;
  if (time < p.vanishUntil) speed *= 1 + EFFECTS.vanishSpeed;
  if (time < p.hasteUntil && p.hasteRuns) speed *= 1 + LAST.crySpeed;
  if (time < p.slowUntil) speed *= 1 - p.slowBy;
  if (time < p.firingUntil) speed = Math.min(speed, GUN_RULES.speed);
  return time < p.busyUntil ? Math.min(speed, RULES.castSpeed) : speed;
}

export const immortal = (u: Unit, time: number) => u.kind === 'player' && time < u.immortalUntil;
export const steady = (u: Unit, time: number) => u.kind === 'player' && time < u.berserkUntil;
export const massive = (u: Unit) => u.kind === 'monster' && u.type === 'boss';
/** Damage a monster deals: its own, or its owner's share. */
export const monsterDamage = (m: Monster, time: number) =>
  m.owner ? powerOf(m.owner, m.bomb ? 'magic' : 'physical', time) * m.share : MONSTERS[m.type].damage;
/** What the passives of archer and assassin add, depending on where the attacker stands. */
export function placed(by: Player, target: Unit) {
  if (by.cls === 'archer' && distance(by.x, by.z, target.x, target.z) > PASSIVES.hawkeyeRange) return 1 + PASSIVES.hawkeyeBonus;
  if (by.cls !== 'assassin') return 1;
  const off = angleBetween(Math.atan2(target.x - by.x, target.z - by.z), target.a);
  return Math.abs(off) < PASSIVES.backstabArc ? 1 + PASSIVES.backstabBonus : 1;
}
