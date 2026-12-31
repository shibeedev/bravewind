import { describe, expect, it } from 'vitest';
import {
  BODY, CAMPS, CLASSES, CLASS_SKILLS, EDGE, FOUND_SKILLS, GATES, GUNS, GUN_RULES, HEAVY, ITEMS, MAP, MONSTERS, POTION, RULES, SKILLS, STEP, ULTIMATES, UPGRADES, leftAfter,
  buildingAt, cleanName, collide, distance, jumpTo, move, outward, pathDistance, pondDistance, pushFor, shelteredAim, solidAt, thicketAt, walled, wayTo,
} from './index.ts';

describe('names', () => {
  it('keep to one line of at most sixteen characters', () => {
    expect(['  Rowan ', 'a\n b', 'x\u202ey\u200bz', '\u200b', 7, null].map(cleanName)).toEqual(['Rowan', 'a b', 'xyz', '', '', '']);
    expect(cleanName('Nguye\u0302\u0303n')).toBe('Nguy\u1ec5n');
    expect([...cleanName('\u{1F5E1}'.repeat(20))]).toHaveLength(16);
  });
});

describe('content matches the design tables', () => {
  it('has four classes with their numbers', () => {
    const table = Object.values(CLASSES).map(({ name, health, stats: s, attack, range }) => [
      name, health, s.physical, s.magic, s.armor, s.resist, s.armorPierce, s.resistPierce, 1 / s.speed, attack, range,
    ]);
    expect(table).toEqual([
      ['Warrior', 220, 12, 8, 20, 10, 0, 0, 0.5, 'physical', 2],
      ['Archer', 160, 14, 8, 10, 10, 0, 0, 0.7, 'physical', 10],
      ['Mage', 160, 8, 16, 5, 20, 0, 0, 0.8, 'magic', 8],
      ['Assassin', 150, 11, 8, 10, 10, 10, 0, expect.closeTo(0.42), 'physical', 1.7],
    ]);
    expect(Object.values(CLASS_SKILLS).map((s) => [s.name, s.type, s.range, s.damage, s.cooldown])).toEqual([
      ['Bull Rush', 'physical', 4, 1.5, 6],
      ['Falcon Dive', 'physical', 12, 1.6, 6],
      ['Fireball', 'magic', 9, 1.4, 6],
      ['Vanish', 'physical', 0, 1.2, 8],
    ]);
    expect([leftAfter(20, 0), leftAfter(20, 20), leftAfter(5, 20)]).toEqual([1 / 1.2, 1, 1]);
  });

  it('has eighteen found skills and six ultimates', () => {
    expect(Object.values(FOUND_SKILLS).map((s) => [s.name, s.range, s.radius, s.damage, s.lasts, s.cooldown, s.type])).toEqual([
      ['Fire Bomb', 8, 3.4, 2, 0, 10, 'magic'],
      ['Lightning', 8, 1.4, 1.8, 1, 10, 'magic'],
      ['Frost Beam', 9.5, 0.9, 1.5, 1.5, 12, 'magic'],
      ['Poison Ring', 0, 7.5, 0.8, 4, 14, 'magic'],
      ['Walking Bomb', 0, 3, 2.2, 3, 18, 'magic'],
      ['Life Drain', 7, 0, 1.4, 2, 14, 'magic'],
      ['Withering Curse', 8, 2.5, 0.9, 5, 14, 'magic'],
      ['Ground Slam', 0, 3, 1, 1, 14, 'physical'],
      ['Grappling Hook', 8, 0, 0.6, 0, 12, 'physical'],
      ['Call Hound', 0, 0, 0.4, 8, 20, 'physical'],
      ['Rolling Boulder', 10, 0.9, 1.7, 0, 12, 'physical'],
      ['Bear Trap', 0, 0.6, 1.5, 40, 14, 'physical'],
      ['Whirling Blades', 0, 2.2, 0.45, 5, 16, 'physical'],
      ['Blink', 5, 0, 0, 0, 8, null],
      ['Stone Shield', 0, 3, 0, 4, 14, null],
      ['Mend', 0, 0, 0, 4, 18, null],
      ['Smoke Screen', 0, 3, 0, 4, 18, null],
      ['War Cry', 0, 0, 0, 5, 16, null],
    ]);
    expect(Object.values(ULTIMATES).map((s) => [s.name, s.range, s.radius, s.damage, s.lasts, s.cooldown, s.type])).toEqual([
      ['Skyfall', 8, 4, 3.5, 1, 45, 'physical'],
      ['Earthsplitter', 12, 1.2, 3.2, 1.2, 45, 'physical'],
      ['Thunderstorm', 0, 6, 0.6, 5, 60, 'magic'],
      ['Meteor Shower', 10, 5, 0.9, 4, 55, 'magic'],
      ['Gravity Well', 8, 6, 2.5, 2.5, 55, 'magic'],
      ['Berserk', 0, 0, 0, 8, 60, null],
    ]);
    expect(UPGRADES).toEqual({ found: { most: 3, gain: 0.2, sooner: 0.05 }, ultimate: { most: 2, gain: 0.25, sooner: 0.1 } });
    // Whatever can be upgraded to the end says what that brings.
    for (const s of Object.values(SKILLS)) expect(s.last !== '', s.name).toBe(!(Object.values(CLASS_SKILLS) as unknown[]).includes(s));
  });

  it('has sixteen items and five monsters', () => {
    const slots = Object.values(ITEMS).map((i) => i.slot);
    expect(['weapon', 'armor', 'charm'].map((slot) => slots.filter((s) => s === slot).length)).toEqual([7, 4, 5]);
    expect(Object.values(HEAVY).map((h) => [h.damage, h.pace, h.range, h.push])).toEqual([[30, 1.1, 2.8, 0.5], [42, 1.5, 1.8, 1]]);
    expect(Object.values(MONSTERS).map((m) => [m.name, m.armor, m.resist])).toEqual([
      ['Zombie', 0, 0], ['Feral Hound', 0, 0], ['Bloater', 0, 25], ['Elite Zombie', 25, 0], ['Bloater King', 30, 30],
    ]);
    expect(Object.keys(MONSTERS)).toHaveLength(5);
    expect(new Set(CAMPS.map((c) => c.kind)).size).toBe(5);
    expect(RULES).toMatchObject({ roomSize: 10, maxLevel: 10, ultimateLevel: 6, extractSeconds: 10, feeBps: 500, sameSkill: 0.5 });
  });
});

describe('guns and potions match the design tables', () => {
  it('has two guns and one potion', () => {
    expect(Object.values(GUNS).map((g) => [g.damage, 1 / g.pace, g.range, g.magazine, g.reload, g.spread > 0])).toEqual([
      [5, 8, 11, 30, 2.5, true],
      [11, 3, 10, 10, 1.5, false],
    ]);
    expect(GUN_RULES.idleReload).toBe(2);
    expect(POTION).toMatchObject({ most: 3, share: 0.4, seconds: 3 });
    expect(RULES).toMatchObject({ crateChance: 0.6, crateWeapon: 0.4, crateSkill: 0.25, shownSeconds: 1.5 });
  });
});

describe('map', () => {
  const free = (x: number, z: number, r = BODY) => {
    const p = { x, z };
    collide(MAP, p, r);
    return distance(p.x, p.z, x, z) < 0.02;
  };

  it('keeps exits, spawns and camps clear', () => {
    expect(GATES).toHaveLength(3);
    for (const g of GATES) for (let a = 0; a < 6.3; a += 0.5) expect(free(g.x + Math.sin(a) * 2, g.z + Math.cos(a) * 2)).toBe(true);
    for (const s of MAP.spawns) expect(free(s.x, s.z)).toBe(true);
    for (const s of MAP.spawns) for (const g of GATES) expect(distance(s.x, s.z, g.x, g.z)).toBeGreaterThan(9);
    for (const c of CAMPS) expect(pondDistance(c.x, c.z)).toBeGreaterThan(1.2);
  });

  it('lets a player walk from every spawn to every exit and into every house', () => {
    const size = Math.floor((EDGE * 2) / 0.5);
    const at = (i: number) => i * 0.5 - EDGE;
    const cell = (v: number) => Math.round((v + EDGE) / 0.5);
    const seen = new Uint8Array((size + 1) ** 2);
    const queue = [[cell(GATES[0].x), cell(GATES[0].z)]];
    for (const [i, j] of queue) {
      if (i < 0 || j < 0 || i > size || j > size || seen[i * (size + 1) + j] || !free(at(i), at(j))) continue;
      seen[i * (size + 1) + j] = 1;
      queue.push([i + 1, j], [i - 1, j], [i, j + 1], [i, j - 1]);
    }
    const reached = (x: number, z: number) => seen[cell(x) * (size + 1) + cell(z)] === 1;
    for (const p of [...GATES, ...MAP.spawns, ...MAP.buildings]) expect(reached(p.x, p.z)).toBe(true);
  });

  it('has nine houses and a windmill, each with one doorway and no other gap', () => {
    expect(MAP.buildings).toHaveLength(10);
    for (const b of MAP.buildings) {
      expect(buildingAt(MAP, b)).toBe(b);
      const alone = { buildings: [b], thickets: [] };
      const outside = (a: number) => outward(b, Math.sin(a) * (b.r + 1), Math.cos(a) * (b.r + 1));
      expect(walled(alone, b, outside(0))).toBeUndefined();
      for (let a = 0.55; a < Math.PI * 2 - 0.55; a += 0.05) expect(walled(alone, b, outside(a))).toBe(b);
    }
  });

  it('has more than twenty patches of tall grass, in the village too, none near an exit', () => {
    expect(MAP.thickets.length).toBeGreaterThanOrEqual(20);
    expect(MAP.thickets.filter((t) => Math.hypot(t.x, t.z) < 24).length).toBeGreaterThanOrEqual(8);
    for (const g of GATES) {
      for (let x = -8; x <= 8; x += 0.25) {
        for (let z = -8; z <= 8; z += 0.25) if (Math.hypot(x, z) <= 8) expect(thicketAt(MAP, { x: g.x + x, z: g.z + z })).toBeUndefined();
      }
    }
    for (const t of MAP.thickets) expect(MAP.buildings.some((b) => distance(b.x, b.z, t.x, t.z) < b.hz)).toBe(false);
  });

  it('is a village and a forest', () => {
    const count = (kind: string) => MAP.props.filter((p) => p.kind === kind).length;
    expect(count('house')).toBe(9);
    expect(count('tree') + count('fir')).toBeGreaterThan(150);
    for (const p of MAP.props) if (p.kind === 'house') expect(pathDistance(p.x, p.z)).toBeGreaterThan(3);
  });
});

describe('movement', () => {
  it('carries a push as far as asked', () => {
    const b = { x: 0, z: 0, vx: pushFor(4, STEP), vz: 0 };
    const open = { ...MAP, near: () => [] };
    for (let i = 0; i < 60; i++) move(open, b, 0, 0, 0, STEP);
    expect(b.x).toBeGreaterThan(3.9);
    expect(b.x).toBeLessThan(4.05);
  });

  it('never ends inside something solid', () => {
    const b = { x: 0, z: 0, vx: 0, vz: 0 };
    for (let i = 0; i < 4000; i++) {
      const a = Math.floor(i / 60) * 2.4;
      move(MAP, b, Math.sin(a), Math.cos(a), 6, STEP);
      expect(solidAt(MAP, b.x, b.z)).toBeNull();
    }
  });

  it('stops every jump, dash and throw at the wall of a house, from both sides', () => {
    for (const b of MAP.buildings) {
      // Everywhere but at the door, which is straight ahead at 0.
      for (let a = 0.7; a < Math.PI * 2 - 0.6; a += 0.1) {
        const outside = outward(b, Math.sin(a) * (b.r + 0.6), Math.cos(a) * (b.r + 0.6));
        const inwards = Math.atan2(b.x - outside.x, b.z - outside.z);
        for (const [from, angle] of [[outside, inwards], [b, inwards + Math.PI]] as const) {
          const home = buildingAt(MAP, from);
          expect(buildingAt(MAP, jumpTo(MAP, from, angle, 5, BODY))).toBe(home);
          const body = { ...from, vx: Math.sin(angle) * pushFor(8, STEP), vz: Math.cos(angle) * pushFor(8, STEP) };
          for (let i = 0; i < 40; i++) move(MAP, body, Math.sin(angle), Math.cos(angle), 6, STEP);
          if (from === b) expect(buildingAt(MAP, body)).toBe(home);
          const target = from === b ? outside : b;
          expect(buildingAt(MAP, shelteredAim(MAP, from, target))).toBe(home);
        }
      }
    }
  });

  it('shows the way around a house, through its door and out again', () => {
    for (const b of MAP.buildings) {
      for (const r of [BODY, 0.75]) {
        for (let a = 0; a < Math.PI * 2; a += 0.4) {
          const outside = { ...outward(b, Math.sin(a) * (b.r + 1.6), Math.cos(a) * (b.r + 1.6)) };
          if (pondDistance(outside.x, outside.z) < 1.4) continue;
          for (const [from, to] of [[outside, b], [b, outside]]) {
            const walker = { x: from.x, z: from.z, vx: 0, vz: 0 };
            const only = { ...MAP, near: () => b.walls };
            for (let i = 0; i < 900 && distance(walker.x, walker.z, to.x, to.z) > 0.5; i++) {
              const next = wayTo({ buildings: [b], thickets: [] }, walker, to, r);
              move(only, walker, next.x - walker.x, next.z - walker.z, 3, STEP, r);
            }
            expect(distance(walker.x, walker.z, to.x, to.z), `house at ${b.x}, ${b.z}, angle ${a.toFixed(1)}`).toBeLessThan(0.6);
          }
        }
      }
    }
  });
});
