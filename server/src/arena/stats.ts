import { CLASSES, EFFECTS, GUNS, GUN_RULES, ITEM_EFFECTS, MONSTERS, PASSIVES, RULES, type GunId, type ItemId } from '@arena/shared';
import type { Monster, Player, Unit } from './types.ts';

export const wears = (p: Player, item: ItemId) => p.worn.includes(item);
const growth = (level: number) => 1 + RULES.growthPerLevel * (level - 1);

export const maxHealth = (p: Player) =>
  Math.round(CLASSES[p.cls].health * growth(p.level) * (wears(p, 'bloodCharm') ? 1 + ITEM_EFFECTS.bloodHealth : 1));

const force = (p: Player, time: number) => growth(p.level) * (time < p.berserkUntil ? 1 + EFFECTS.berserkDamage : 1);
/** Damage of one basic attack of the class: the 100% every skill is measured in, also with a gun in hand. */
export const attackOf = (p: Player, time: number) =>
  CLASSES[p.cls].damage * force(p, time) * (wears(p, 'forgedSteel') ? 1 + ITEM_EFFECTS.steelDamage : 1);
export const bulletOf = (p: Player, gun: GunId, time: number) => GUNS[gun].damage * force(p, time);

export const cooldownFactor = (p: Player) => (wears(p, 'swiftCharm') ? 1 - ITEM_EFFECTS.swiftCut : 1);

export function speedOf(p: Player, time: number) {
  if (time < p.stunUntil) return 0;
  let speed: number = RULES.runSpeed;
  if (wears(p, 'windCloak')) speed *= 1 + ITEM_EFFECTS.cloakSpeed;
  if (time < p.berserkUntil) speed *= 1 + EFFECTS.berserkSpeed;
  if (time < p.slowUntil) speed *= 1 - EFFECTS.slow;
  if (time < p.firingUntil) speed = Math.min(speed, GUN_RULES.speed);
  return time < p.busyUntil ? Math.min(speed, RULES.castSpeed) : speed;
}

export const immortal = (u: Unit, time: number) => u.kind === 'player' && time < u.immortalUntil;
export const steady = (u: Unit, time: number) => u.kind === 'player' && time < u.berserkUntil;
export const heavy = (u: Unit) => u.kind === 'monster' && u.type === 'boss';
/** Damage a monster deals: its own, or its owner's share. */
export const monsterDamage = (m: Monster, time: number) =>
  m.owner ? attackOf(m.owner, time) * m.share : MONSTERS[m.type].damage;
export const hawkeye = (p: Player, metres: number) =>
  p.cls === 'archer' && metres > PASSIVES.hawkeyeRange ? 1 + PASSIVES.hawkeyeBonus : 1;
