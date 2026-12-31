import {
  CLASSES, CLASS_IDS, GUNS, HEAVY, ITEMS, POTION, RULES, SKILLS, SLOTS, gunOf, heavyOf, upgradesOf, type ItemId, type LootRef, type MonsterId, type SelfView, type SkillId,
} from '@arena/shared';

/** From which level a bot takes on a monster, and while nothing can hurt it. The boss is never worth it for one fighter alone. */
export const BRAVE: Record<MonsterId, number> = { zombie: 1, hound: 4, bloater: 2, elite: 7, boss: Infinity };
export const BOLD: Record<MonsterId, number> = { zombie: 1, hound: 1, bloater: 1, elite: 3, boss: Infinity };

/** These find their own target, also a player who comes by later. */
export const AIMLESS: ReadonlySet<SkillId> = new Set(['callHound', 'bearTrap', 'walkingBomb'] as const);

/** How much it likes to wear each item. A better one replaces what is in the slot. */
const TASTE: Record<ItemId, number> = {
  ak: 4, pistol: 3, greatsword: 3, warhammer: 2, stormCore: 2, houndFang: 2, forgedSteel: 2,
  leatherCoat: 3, runedCoat: 2, thornMail: 2, windCloak: 2,
  bloodCharm: 3, frenzyCharm: 3, piercingCharm: 2, vigorCharm: 3, swiftCharm: 2,
};

/** The class, told by its skill. */
const classOf = (me: SelfView) => CLASSES[CLASS_IDS.find((c) => CLASSES[c].active === me.skills[0])!];

/** Whether something on the ground is worth the walk. */
export function wants(me: SelfView, ref: LootRef) {
  if (ref.kind === 'potion') return me.potions < POTION.most;
  if (ref.kind === 'item') {
    // Whoever fights from afar keeps its distance.
    if (ref.id in HEAVY && classOf(me).range > 5) return false;
    const worn = me.worn[SLOTS.indexOf(ITEMS[ref.id].slot)];
    return !worn || TASTE[ref.id] > TASTE[worn];
  }
  if (ref.kind !== 'skill' && ref.kind !== 'ultimate') return true;
  if (ref.kind === 'ultimate' && me.level < RULES.ultimateLevel) return false;
  const slot = me.skills.indexOf(ref.id);
  if (slot > 0) return me.upgrades[slot] < upgradesOf(ref.id).most;
  return ref.kind === 'ultimate' ? !me.skills[3] : !me.skills[1] || !me.skills[2];
}

/** How far the basic attack reaches with whatever is in the hand. */
export function reachOf(me: SelfView) {
  const [gun, heavy] = [gunOf(me.worn), heavyOf(me.worn)];
  if (gun) return GUNS[gun].range;
  if (heavy) return HEAVY[heavy].ahead + HEAVY[heavy].range;
  return classOf(me).range;
}

export interface Moment {
  /** Metres to the skin of the target. */
  gap: number;
  /** The target is a player, or a monster that is hard to kill. */
  tough: boolean;
  player: boolean;
  /** Share of the own health that is left. */
  health: number;
  melee: boolean;
  fleeing: boolean;
}

/** Whether this is a moment for a skill. Nobody trusts the whole range of one. */
export function worthCasting(id: SkillId, { gap, tough, player, health, melee, fleeing }: Moment) {
  const { range, radius } = SKILLS[id];
  switch (id) {
    case 'bullRush':
      return !fleeing && gap > 0.8 && gap < range;
    case 'grapplingHook':
      return !fleeing && melee && gap > 2.5 && gap < range * 0.8;
    case 'vanish':
      return fleeing || (player && gap > 2 && gap < 8);
    case 'blink':
      return fleeing || (player && melee && gap > 4 && gap < 7);
    case 'smokeScreen':
      return fleeing;
    case 'stoneShield':
      return gap < 5 && health < 0.7;
    case 'mend':
      return health < 0.6 && gap > 8;
    case 'warCry':
      return !fleeing && gap < (melee ? 2 : 7);
    case 'berserk':
      return !fleeing && tough && gap < 5;
    case 'lifeDrain':
      return health < 0.85 && gap < range * 0.8;
    case 'callHound':
      return gap < 8;
    case 'bearTrap':
      return tough && gap < 5;
    case 'walkingBomb':
      return tough && gap > 2 && gap < 6;
    case 'groundSlam':
    case 'whirlingBlades':
      return gap < radius * 0.8;
    case 'poisonRing':
      return gap < radius * 0.6;
    case 'thunderstorm':
      return tough && gap < radius * 0.7;
    case 'skyfall':
    case 'earthsplitter':
    case 'meteorShower':
    case 'gravityWell':
      return tough && gap < range * 0.8;
    default:
      return gap < range * 0.8;
  }
}
