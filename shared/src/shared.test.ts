import { describe, expect, it } from 'vitest';
import {
  BODY, CAMPS, CLASSES, CLASS_SKILLS, EDGE, FOUND_SKILLS, GATES, ITEMS, MAP, MONSTERS, RULES, STEP, ULTIMATES,
  collide, distance, jumpTo, move, pathDistance, pondDistance, pushFor, solidAt,
} from './index.ts';

describe('content matches the design tables', () => {
  it('has three classes with their numbers', () => {
    const table = Object.values(CLASSES).map((c) => [c.name, c.health, c.damage, c.pace, c.range]);
    expect(table).toEqual([
      ['Warrior', 220, 12, 0.5, 2],
      ['Archer', 160, 14, 0.7, 10],
      ['Mage', 160, 16, 0.8, 8],
    ]);
    expect(Object.values(CLASS_SKILLS).map((s) => [s.range, s.damage, s.cooldown])).toEqual([
      [4, 1.5, 6],
      [12, 1.6, 6],
      [9, 1.4, 6],
    ]);
  });

  it('has twelve found skills and three ultimates', () => {
    expect(Object.values(FOUND_SKILLS).map((s) => [s.name, s.range, s.radius, s.damage, s.lasts, s.cooldown])).toEqual([
      ['Fire Bomb', 8, 3.4, 2, 0, 10],
      ['Lightning', 8, 1.4, 1.8, 1, 10],
      ['Frost Beam', 9.5, 0.9, 1.5, 1.5, 12],
      ['Poison Ring', 0, 7.5, 0.8, 4, 14],
      ['Ground Slam', 0, 3, 1, 1, 14],
      ['Blink', 5, 0, 0, 0, 8],
      ['Stone Shield', 0, 0, 0, 4, 14],
      ['Mend', 0, 0, 0, 4, 18],
      ['Smoke Screen', 0, 3, 0, 4, 18],
      ['Grappling Hook', 8, 0, 0.6, 0, 12],
      ['Call Hound', 0, 0, 0.4, 8, 20],
      ['Walking Bomb', 0, 3, 2.2, 3, 18],
    ]);
    expect(Object.values(ULTIMATES).map((s) => [s.name, s.radius, s.damage, s.lasts, s.cooldown])).toEqual([
      ['Skyfall', 4, 3.5, 1, 45],
      ['Thunderstorm', 6, 0.6, 5, 60],
      ['Berserk', 0, 0, 8, 60],
    ]);
  });

  it('has nine items, three for each slot, and five monsters', () => {
    const slots = Object.values(ITEMS).map((i) => i.slot);
    for (const slot of ['weapon', 'armor', 'charm']) expect(slots.filter((s) => s === slot)).toHaveLength(3);
    expect(Object.keys(MONSTERS)).toHaveLength(5);
    expect(new Set(CAMPS.map((c) => c.kind)).size).toBe(5);
    expect(RULES).toMatchObject({ roomSize: 10, maxLevel: 10, ultimateLevel: 6, extractSeconds: 10, feeBps: 500 });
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

  it('lets a player walk from every spawn to every exit', () => {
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
    for (const p of [...GATES, ...MAP.spawns]) expect(reached(p.x, p.z)).toBe(true);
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

  it('stops a jump before a house', () => {
    const house = MAP.solids.find((s) => s.house && s.box)!;
    const from = { x: house.x, z: house.z + 5.5 };
    const to = jumpTo(MAP, from, Math.PI, 5, BODY);
    expect(solidAt(MAP, to.x, to.z)).toBeNull();
    expect(to.z).toBeGreaterThan(house.z);
  });
});
