import {
  FOUND_SKILL_IDS, GUNS, ITEMS, ITEM_IDS, MONSTERS, POTION, RULES, SLOTS, ULTIMATE_IDS, WEAPON_IDS, distance, gunOf, outward, settle, walled,
  type LootRef, type RefuseReason,
} from '@arena/shared';
import type { Arena } from './arena.ts';
import type { Loot, Monster, Player } from './types.ts';

const KEEP_SECONDS = 180;
/** From the back wall of a house to its chest. */
const CRATE_BACK = 0.85;

export function dropLoot(arena: Arena, ref: LootRef, at: { x: number; z: number }, extra: Partial<Loot> = {}): Loot {
  const spot = settle(arena.map, at, 0.35);
  const loot: Loot = {
    id: arena.id(), ref, x: spot.x, z: spot.z, inside: [], from: '', amount: 0n,
    // Money stays until somebody takes it or the room closes.
    expires: ref.kind === 'money' ? Infinity : arena.time + KEEP_SECONDS,
    ...extra,
  };
  arena.loot.set(loot.id, loot);
  arena.emit({ e: 'drop', x: loot.x, z: loot.z }, loot);
  return loot;
}

/** A spot next to another one, on the same side of every wall. */
const beside = (arena: Arena, at: { x: number; z: number }, a: number) => {
  for (let i = 0; i < 6; i++) {
    const spot = settle(arena.map, { x: at.x + Math.sin(a + i) * 0.95, z: at.z + Math.cos(a + i) * 0.95 }, 0.35);
    if (!walled(arena.map, at, spot)) return spot;
  }
  return at;
};
const around = (arena: Arena, at: { x: number; z: number }) => beside(arena, at, arena.random() * Math.PI * 2);
const any = <T>(arena: Arena, list: readonly T[]) => list[Math.floor(arena.random() * list.length)];
const anyItem = (arena: Arena): LootRef => ({ kind: 'item', id: any(arena, ITEM_IDS) });

/** Puts chests into the houses, once, when the match starts. */
export function stock(arena: Arena) {
  for (const b of arena.map.buildings) {
    if (arena.random() >= RULES.crateChance) continue;
    const inside = Array.from({ length: arena.random() < RULES.crateSecond ? 2 : 1 }, (): LootRef => {
      const dice = arena.random();
      if (dice < RULES.crateWeapon) return { kind: 'item', id: any(arena, WEAPON_IDS) };
      return dice < RULES.crateWeapon + RULES.crateSkill ? { kind: 'skill', id: any(arena, FOUND_SKILL_IDS) } : { kind: 'potion' };
    });
    dropLoot(arena, { kind: 'crate' }, outward(b, 0, CRATE_BACK - b.hz), { inside, expires: Infinity });
  }
}

/** What a monster leaves behind. Never money: that only comes from players. */
export function dropFrom(arena: Arena, m: Monster) {
  const def = MONSTERS[m.type];
  if (m.type === 'boss') dropLoot(arena, anyItem(arena), around(arena, m));
  else if (arena.random() < def.drop) {
    const ref: LootRef = arena.random() < 0.5 ? anyItem(arena) : { kind: 'skill', id: any(arena, FOUND_SKILL_IDS) };
    dropLoot(arena, ref, around(arena, m));
  }
  if (arena.random() < def.ultimate) dropLoot(arena, { kind: 'ultimate', id: any(arena, ULTIMATE_IDS) }, around(arena, m));
}

/** A player presses the button next to something on the ground. */
export function pick(arena: Arena, p: Player, id: number) {
  const loot = arena.loot.get(id);
  if (!loot || distance(p.x, p.z, loot.x, loot.z) > RULES.pickupRadius + 0.3 || walled(arena.map, p, loot)) return refuse(p, 'nothingHere');
  const { ref } = loot;
  const why = objection(p, ref);
  if (why) return refuse(p, why);
  arena.loot.delete(loot.id);
  if (ref.kind === 'chest' || ref.kind === 'crate') {
    // The first one falls towards whoever opens it.
    const front = Math.atan2(p.x - loot.x, p.z - loot.z);
    loot.inside.forEach((inside, i) => dropLoot(arena, inside, beside(arena, loot, front + (i / loot.inside.length) * Math.PI * 2)));
  } else if (ref.kind === 'potion') p.potions++;
  else if (ref.kind === 'money') {
    arena.ledger.pick(loot.from, p.code);
    arena.addMoney(p, loot.amount);
  } else if (ref.kind === 'item') {
    const slot = SLOTS.indexOf(ITEMS[ref.id].slot);
    const old = p.worn[slot];
    p.worn[slot] = ref.id;
    arena.refresh(p);
    if (slot === 0) {
      const gun = gunOf(p.worn);
      p.ammo = p.burst = 0;
      p.loadedAt = gun ? arena.time + GUNS[gun].reload : 0;
    }
    if (old) dropLoot(arena, { kind: 'item', id: old }, loot);
  } else if (ref.kind === 'skill') p.found[p.found[0] ? 1 : 0] = ref.id;
  else p.ultimate = ref.id;
  p.notices.push({ n: 'picked', ref, amount: ref.kind === 'money' ? loot.amount.toString() : undefined });
}

/** Skills are for good: a full slot cannot be emptied or replaced. */
function objection(p: Player, ref: LootRef): RefuseReason | null {
  if (ref.kind === 'potion' && p.potions >= POTION.most) return 'potionsFull';
  if (ref.kind === 'skill') {
    if (p.found.includes(ref.id)) return 'duplicate';
    if (p.found[0] && p.found[1]) return 'slotsFull';
  }
  if (ref.kind === 'ultimate') {
    if (p.level < RULES.ultimateLevel) return 'ultimateLevel';
    if (p.ultimate) return 'ultimateTaken';
  }
  return null;
}

/** Drinks a potion. Healing starts at once and lasts until the first hit. */
export function drink(arena: Arena, p: Player) {
  if (!p.potions || arena.time < p.drinkUntil || arena.time < p.stunUntil) return;
  if (p.health >= p.maxHealth) return refuse(p, 'fullHealth');
  p.potions--;
  p.drinkUntil = arena.time + POTION.seconds;
}

const refuse = (p: Player, why: RefuseReason) => void p.notices.push({ n: 'refused', why });
