import { MAP, buildingAt, distance, outward, thicketAt, type Building, type LootRef, type Snapshot } from '@arena/shared';
import { describe, expect, it } from 'vitest';
import { hurtArea } from './damage.ts';
import { dropLoot } from './loot.ts';
import { Bench, dice, lost } from './testkit.ts';
import { Arena } from './arena.ts';
import type { Player } from './types.ts';

const town = () => new Bench({ field: false });
/** A house on open ground, and spots around it in its own directions. */
const HOUSE = MAP.buildings[0];
const spot = (b: Building, x: number, z: number) => outward(b, x, z);
const BUSH = MAP.thickets[0];
const at = (b: Bench, code: string, p: { x: number; z: number }, cls?: Player['cls']) => b.add(code, p.x, p.z, cls);
const tells = (s: Snapshot, p: Player) =>
  s.players.some((q) => q.id === p.id) || s.events.some((e) => ('id' in e && e.id === p.id) || ('x' in e && distance(e.x, e.z, p.x, p.z) < 1.5));

describe('houses', () => {
  it('hide players, monsters and things from everybody outside, but not the other way round', () => {
    for (const house of MAP.buildings) {
      const b = town();
      const inside = at(b, 'in', house);
      const mate = at(b, 'mate', spot(house, 0.9, 0));
      const outside = at(b, 'out', spot(house, 0, house.hz + 2));
      dropLoot(b.arena, { kind: 'item', id: 'houndFang' }, spot(house, 0, -0.9));
      b.monster('zombie', house.x - 0.9, house.z);
      const seen = b.view(outside);
      expect([seen.players.length, seen.monsters.length, seen.loot.length]).toEqual([0, 0, 0]);
      expect(b.view(inside).players.map((p) => p.id).sort()).toEqual([mate.id, outside.id].sort());
      expect(b.view(mate).monsters).toHaveLength(1);
      expect(b.view(mate).loot.some((l) => l.ref.kind === 'item')).toBe(true);
      expect([b.view(inside).me.hidden, b.view(outside).me.hidden]).toEqual([true, false]);
    }
  });

  it('give away whoever attacks, uses a skill or is hit in there, for 1.5 seconds', () => {
    const acts: ((b: Bench, p: Player, q: Player) => void)[] = [
      (b, p) => b.attack(p, spot(HOUSE, 0, 9), 0.05),
      (b, p) => b.cast(p, 0, p),
      (b, p, q) => hurtArea(b.arena, p.x, p.z, 0.3, { type: 'physical', by: q, damage: 5 }),
    ];
    for (const act of acts) {
      const b = town();
      const p = at(b, 'in', HOUSE, 'archer');
      const q = at(b, 'out', spot(HOUSE, 0, HOUSE.hz + 3));
      expect(tells(b.view(q), p)).toBe(false);
      act(b, p, q);
      b.run(0.1);
      expect(b.view(q).players.map((v) => v.id)).toEqual([p.id]);
      expect(b.view(p).me.hidden).toBe(false);
      b.run(1.5);
      expect(b.view(q).players).toEqual([]);
      expect(b.view(p).me.hidden).toBe(true);
    }
  });

  it('have walls that stop arrows, blades, blasts and bolts, and a door that does not', () => {
    const behind = spot(HOUSE, 0, -HOUSE.hz - 0.9);
    for (const cls of ['archer', 'mage', 'warrior', 'assassin'] as const) {
      const b = town();
      const v = at(b, 'v', spot(HOUSE, 0, -HOUSE.hz + 0.9));
      const p = at(b, 'p', behind, cls);
      b.attack(p, v, 2);
      b.cast(p, 0, v);
      b.run(1);
      expect(lost(v)).toBe(0);
      expect(buildingAt(MAP, p)).toBeUndefined();
    }
    for (const id of ['fireBomb', 'lightning', 'frostBeam', 'poisonRing', 'groundSlam', 'grapplingHook', 'lifeDrain', 'witheringCurse', 'rollingBoulder', 'whirlingBlades'] as const) {
      const b = town();
      const v = at(b, 'v', spot(HOUSE, 0, -HOUSE.hz + 0.9));
      const p = at(b, 'p', behind);
      b.give(p, { found: [id] });
      p.aim = { x: v.x, z: v.z };
      b.cast(p, 1, v);
      b.run(6);
      expect(lost(v), id).toBe(0);
    }
    const b = town();
    const v = at(b, 'v', spot(HOUSE, 0, -1));
    const p = at(b, 'p', spot(HOUSE, 0, HOUSE.hz + 3), 'archer');
    b.attack(p, v, 0.6);
    expect(lost(v)).toBeGreaterThan(0);
  });

  it('show the end of a shot to whoever saw it leave, so no arrow seems to fly on through the house', () => {
    const b = town();
    const p = at(b, 'p', spot(HOUSE, 0, HOUSE.hz + 3), 'archer');
    const q = at(b, 'q', spot(HOUSE, 2, HOUSE.hz + 4));
    b.attack(p, HOUSE, 0.05);
    const seen: string[] = [];
    b.run(0.6, () => seen.push(...b.arena.events.filter((e) => e.event.e === 'shotEnd').map(() => b.view(q).events.map((e) => e.e).join())));
    expect(seen.join()).toContain('shotEnd');
  });

  it('keep every jump on its own side of the wall and the roof', () => {
    const [inside, outside] = [spot(HOUSE, 0, -HOUSE.hz + 1), spot(HOUSE, 0, -HOUSE.hz - 1.2)];
    for (const [from, to] of [[inside, outside], [outside, inside]]) {
      for (const skill of ['blink', 'skyfall', 'bullRush'] as const) {
        const b = town();
        const p = at(b, 'p', from);
        b.give(p, { level: 6, found: ['blink'], ultimate: 'skyfall' });
        b.cast(p, skill === 'bullRush' ? 0 : skill === 'blink' ? 1 : 3, to);
        b.run(1.2);
        expect(buildingAt(MAP, p), skill).toBe(buildingAt(MAP, from));
      }
      const b = town();
      const [p, v] = [at(b, 'p', to), at(b, 'v', from)];
      for (let i = 0; i < 6; i++) hurtArea(b.arena, v.x + (from.x - to.x) * 0.2, v.z + (from.z - to.z) * 0.2, 1, { type: 'physical', by: p, damage: 1, push: 5 });
      b.run(1);
      expect(buildingAt(MAP, v)).toBe(buildingAt(MAP, from));
    }
  });

  it('let monsters in after their prey, through the door', () => {
    for (const kind of ['zombie', 'elite', 'hound', 'bloater'] as const) {
      const b = town();
      const p = at(b, 'p', spot(HOUSE, 0, HOUSE.hz + 2));
      p.maxHealth = p.health = 10_000;
      const from = spot(HOUSE, 2.5, HOUSE.hz + 3);
      const m = b.monster(kind, from.x, from.z);
      b.run(0.2);
      expect(m.target).toBe(p);
      Object.assign(p, spot(HOUSE, -1.6, -1.2));
      let came = false;
      b.run(9, () => {
        came ||= buildingAt(MAP, m) === HOUSE;
      });
      expect(came, kind).toBe(true);
      expect(lost(p), kind).toBeGreaterThan(0);
    }
  });

  it('do not let monsters notice or hit anybody through a wall', () => {
    const b = town();
    const p = at(b, 'p', spot(HOUSE, 0, -HOUSE.hz + 0.6));
    const from = spot(HOUSE, 0, -HOUSE.hz - 0.7);
    const m = b.monster('elite', from.x, from.z);
    b.run(4);
    expect(m.target).toBeNull();
    expect(lost(p)).toBe(0);
  });
});

describe('chests in houses', () => {
  const matches = (n: number) =>
    Array.from({ length: n }, (_, i) => {
      const arena = new Arena({ stake: 1n, random: dice(i * 7919 + 13), onLeave: () => {}, ledger: { kill() {}, fall() {}, pick() {}, extract() {} } });
      return [...arena.loot.values()];
    });

  it('stand in 60% of the houses when the match starts, with one or two things', () => {
    const all = matches(400);
    const crates = all.flat();
    expect(crates.every((l) => l.ref.kind === 'crate' && l.expires === Infinity)).toBe(true);
    expect(crates.length / (400 * 10)).toBeGreaterThan(0.57);
    expect(crates.length / (400 * 10)).toBeLessThan(0.63);
    expect(new Set(crates.map((l) => l.inside.length))).toEqual(new Set([1, 2]));
    for (const l of crates) expect(buildingAt(MAP, l)).toBeDefined();
    const things = crates.flatMap((l) => l.inside);
    const share = (is: (r: LootRef) => boolean) => things.filter(is).length / things.length;
    expect(share((r) => r.kind === 'item')).toBeCloseTo(0.4, 1);
    expect(share((r) => r.kind === 'skill')).toBeCloseTo(0.25, 1);
    expect(share((r) => r.kind === 'potion')).toBeCloseTo(0.35, 1);
    const weapons = new Set(things.flatMap((r) => (r.kind === 'item' ? [r.id] : [])));
    expect([...weapons].sort()).toEqual(['ak', 'forgedSteel', 'greatsword', 'houndFang', 'pistol', 'stormCore', 'warhammer']);
  });

  it('drop their things in the same house and never come back', () => {
    const b = town();
    const crates = [...b.arena.loot.values()];
    expect(crates.length).toBeGreaterThan(0);
    for (const crate of crates) {
      const house = buildingAt(MAP, crate)!;
      const p = at(b, `p${crate.id}`, spot(house, 0, -house.hz + 1.9));
      b.arena.pick(p, crate.id);
      const dropped = [...b.arena.loot.values()].filter((l) => l.id > crate.id && l.ref.kind !== 'crate' && buildingAt(MAP, l) === house);
      expect(dropped.map((l) => l.ref)).toEqual(crate.inside);
      b.arena.players.delete(p.id);
    }
    b.run(620);
    expect([...b.arena.loot.values()].some((l) => l.ref.kind === 'crate')).toBe(false);
  });

  it('cannot be reached through the wall', () => {
    const b = town();
    const crate = dropLoot(b.arena, { kind: 'crate' }, spot(HOUSE, 0, -HOUSE.hz + 0.85), { inside: [{ kind: 'potion' }] });
    const p = at(b, 'p', spot(HOUSE, 0, -HOUSE.hz - 0.6));
    b.arena.pick(p, crate.id);
    expect(b.arena.loot.has(crate.id)).toBe(true);
    expect(b.view(p).notices).toContainEqual({ n: 'refused', why: 'nothingHere' });
  });
});

describe('potions', () => {
  const holder = () => {
    const b = new Bench();
    const p = b.add('p', 0, 0);
    p.potions = 2;
    p.health = 50;
    return { b, p };
  };

  it('are carried, three at most', () => {
    const b = new Bench();
    const p = b.add('p', 0, 0);
    for (let i = 0; i < 4; i++) b.arena.pick(p, dropLoot(b.arena, { kind: 'potion' }, p).id);
    const { me, notices } = b.view(p);
    expect(me.potions).toBe(3);
    expect(notices.at(-1)).toEqual({ n: 'refused', why: 'potionsFull' });
    expect([...b.arena.loot.values()].filter((l) => l.ref.kind === 'potion')).toHaveLength(1);
  });

  it('heal 40% of the full health over three seconds', () => {
    const { b, p } = holder();
    b.arena.drink(p);
    b.arena.drink(p);
    expect(p.potions).toBe(1);
    b.run(1.5);
    expect(p.health).toBeCloseTo(50 + 220 * 0.2, 0);
    b.run(2);
    expect(p.health).toBeCloseTo(50 + 220 * 0.4, 0);
  });

  it('stop healing at the first hit', () => {
    const { b, p } = holder();
    b.arena.drink(p);
    b.run(1.5);
    hurtArea(b.arena, 0, 0, 1, { type: 'physical', by: b.add('v', 9, 0), damage: 10 });
    const left = p.health;
    b.run(2);
    expect(p.health).toBe(left);
  });

  it('are not wasted at full health', () => {
    const { b, p } = holder();
    p.health = p.maxHealth;
    b.arena.drink(p);
    expect(p.potions).toBe(2);
  });

  it('fall into the chest of the dead', () => {
    const { b, p } = holder();
    b.arena.fall(p, 'fell');
    const chest = [...b.arena.loot.values()].find((l) => l.ref.kind === 'chest')!;
    expect(chest.inside).toEqual([{ kind: 'potion' }, { kind: 'potion' }]);
  });
});

describe('tall grass', () => {
  it('hides players from everybody outside of it, on every patch of the map', () => {
    for (const bush of MAP.thickets) {
      const b = town();
      const p = at(b, 'p', bush);
      const mate = at(b, 'mate', outward(bush, bush.rx * 0.7, 0));
      const q = at(b, 'q', { x: bush.x * 0.9, z: bush.z * 0.9 + 4 });
      if (thicketAt(MAP, q) || buildingAt(MAP, q)) continue;
      expect(tells(b.view(q), p)).toBe(false);
      expect(b.view(mate).players.map((v) => v.id)).toContain(p.id);
      expect(b.view(p).players.map((v) => v.id).sort()).toEqual([mate.id, q.id].sort());
      expect([b.view(p).me.hidden, b.view(q).me.hidden]).toEqual([true, false]);
    }
  });

  it('gives away whoever attacks or is hit for 1.5 seconds, and does not protect', () => {
    const b = town();
    const p = at(b, 'p', BUSH, 'archer');
    const q = at(b, 'q', { x: BUSH.x, z: BUSH.z + 5 }, 'archer');
    b.attack(p, { x: 40, z: 40 }, 0.05);
    expect(b.view(q).players.map((v) => v.id)).toEqual([p.id]);
    b.run(1.4);
    expect(b.view(q).players).toHaveLength(1);
    b.run(0.2);
    expect(b.view(q).players).toHaveLength(0);
    b.attack(q, p, 0.6);
    expect(lost(p)).toBeGreaterThan(0);
    expect(b.view(q).players).toHaveLength(1);
  });

  it('shakes off monsters, until their prey is seen again', () => {
    const b = town();
    const p = at(b, 'p', { x: BUSH.x, z: BUSH.z + 3 });
    p.maxHealth = p.health = 10_000;
    const m = b.monster('zombie', BUSH.x, BUSH.z + 6);
    b.run(0.2);
    expect(m.target).toBe(p);
    Object.assign(p, { x: BUSH.x, z: BUSH.z });
    p.shownUntil = 0;
    b.run(0.2);
    expect(m.target).toBeNull();
    b.arena.show(p);
    b.run(0.2);
    expect(m.target).toBe(p);
  });

  it('does not hide the richest player from the map', () => {
    const b = town();
    const p = at(b, 'p', BUSH);
    const q = at(b, 'q', { x: 40, z: 40 });
    b.arena.addMoney(p, 5n);
    expect(b.view(q).shown).toMatchObject({ me: false, level: 1 });
    expect(b.view(q).players).toEqual([]);
  });
});
