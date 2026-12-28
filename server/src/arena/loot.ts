import {
  FOUND_SKILL_IDS, ITEMS, ITEM_IDS, MONSTERS, RULES, SLOTS, ULTIMATE_IDS, distance, settle, type LootRef, type RefuseReason,
} from '@arena/shared';
import type { Arena } from './arena.ts';
import type { Loot, Monster, Player } from './types.ts';

const KEEP_SECONDS = 180;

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

const around = (arena: Arena, at: { x: number; z: number }) => {
  const a = arena.random() * Math.PI * 2;
  return { x: at.x + Math.sin(a) * 0.9, z: at.z + Math.cos(a) * 0.9 };
};
const any = <T>(arena: Arena, list: readonly T[]) => list[Math.floor(arena.random() * list.length)];
const anyItem = (arena: Arena): LootRef => ({ kind: 'item', id: any(arena, ITEM_IDS) });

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
  if (!loot || distance(p.x, p.z, loot.x, loot.z) > RULES.pickupRadius + 0.3) return refuse(p, 'nothingHere');
  const { ref } = loot;
  const why = objection(p, ref);
  if (why) return refuse(p, why);
  arena.loot.delete(loot.id);
  if (ref.kind === 'chest') {
    loot.inside.forEach((inside, i) => {
      const a = (i / loot.inside.length) * Math.PI * 2;
      dropLoot(arena, inside, { x: loot.x + Math.sin(a), z: loot.z + Math.cos(a) });
    });
  } else if (ref.kind === 'money') {
    arena.ledger.pick(loot.from, p.code);
    arena.addMoney(p, loot.amount);
  } else if (ref.kind === 'item') {
    const slot = SLOTS.indexOf(ITEMS[ref.id].slot);
    const old = p.worn[slot];
    p.worn[slot] = ref.id;
    arena.refresh(p);
    if (old) dropLoot(arena, { kind: 'item', id: old }, loot);
  } else if (ref.kind === 'skill') p.found[p.found[0] ? 1 : 0] = ref.id;
  else p.ultimate = ref.id;
  p.notices.push({ n: 'picked', ref, amount: ref.kind === 'money' ? loot.amount.toString() : undefined });
}

/** Skills are for good: a full slot cannot be emptied or replaced. */
function objection(p: Player, ref: LootRef): RefuseReason | null {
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

const refuse = (p: Player, why: RefuseReason) => void p.notices.push({ n: 'refused', why });
