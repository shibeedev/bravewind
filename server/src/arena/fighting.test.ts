import { CLASSES, FLAG, SKILLS, distance, type FoundSkillId, type SkillId, type UltimateId } from '@arena/shared';
import { describe, expect, it } from 'vitest';
import { hurt } from './damage.ts';
import { speedOf } from './stats.ts';
import { Bench, bare, lost } from './testkit.ts';
import type { Player } from './types.ts';

/** A caster at the origin and a very healthy target to the right of it, both without armor. */
function duel(x: number, cls: Player['cls'] = 'warrior') {
  const b = new Bench();
  const p = bare(b.add('p', 0, 0, cls));
  const v = bare(b.add('v', x, 0));
  v.maxHealth = v.health = 10_000;
  return { b, p, v };
}
/** 100% of a skill in the hands of a warrior. */
const hundred = (id: SkillId) => CLASSES.warrior.stats[SKILLS[id].type ?? 'physical'];
function withSkill(id: FoundSkillId, x: number, upgrades = 0) {
  const d = duel(x);
  d.b.give(d.p, { found: [id], upgrades });
  return { ...d, hit: hundred(id) };
}
function withUltimate(id: UltimateId, x: number, upgrades = 0) {
  const d = duel(x);
  d.b.give(d.p, { ultimate: id, level: 6, upgrades });
  return { ...d, hit: hundred(id) * 1.25 };
}

describe('classes', () => {
  it('warrior cuts everything in front within 2 m and heals for 5%', () => {
    const { b, p, v } = duel(2.3);
    const [side, behind] = [bare(b.add('s', 1, 1.2)), b.add('h', -1.5, 0)];
    p.health = 100;
    b.attack(p, v, 0.4);
    expect([lost(v), lost(side), lost(behind)]).toEqual([12, 12, 0]);
    expect(p.health).toBeCloseTo(100 + 24 * 0.05);
    v.x = 2.6;
    v.vx = 0;
    b.attack(p, v, 0.4);
    expect(lost(v)).toBe(12);
  });

  it('archer hits the first target up to 10 m away, 20% harder beyond 7 m', () => {
    const { b, p, v } = duel(9.8, 'archer');
    b.attack(p, v, 0.65);
    expect(lost(v)).toBeCloseTo(14 * 1.2);
    const near = bare(b.add('n', 5, 0));
    b.attack(p, v, 0.7);
    expect([lost(v), lost(near)]).toEqual([expect.closeTo(16.8), 14]);
    const { b: b2, p: p2, v: v2 } = duel(11.5, 'archer');
    b2.attack(p2, v2, 0.65);
    b2.run(1);
    expect(lost(v2)).toBe(0);
  });

  it('mage orbs reach 8 m and blast 1 m', () => {
    const { b, p, v } = duel(7, 'mage');
    const beside = bare(b.add('n', 7.1, 1.1));
    b.attack(p, v, 0.75);
    b.run(0.5);
    expect([lost(v), lost(beside)]).toEqual([16, 16]);
  });

  it('mage skills shorten the other cooldowns by a second', () => {
    const { b, p, v } = duel(6, 'mage');
    b.give(p, { found: ['mend', 'fireBomb'] });
    b.cast(p, 1, p);
    b.run(1);
    b.cast(p, 0, v);
    expect(p.ready[1] - b.arena.time).toBeCloseTo(18 - 1 - 1, 1);
    expect(p.ready[0] - b.arena.time).toBeCloseTo(6);
  });
});

describe('class skills', () => {
  it('Bull Rush carries 4 m, rams for 150%, once each, and throws back', () => {
    const { b, p, v } = duel(2.5);
    b.cast(p, 0, { x: 9, z: 0 });
    b.run(1);
    expect(p.x).toBeGreaterThan(3.7);
    expect(p.x).toBeLessThan(4.1);
    expect(lost(v)).toBeCloseTo(12 * 1.5);
    expect(v.x).toBeCloseTo(3.5, 1);
    expect(p.ready[0]).toBeCloseTo(6);
  });

  it('Falcon Dive goes through everyone for 12 m', () => {
    const { b, p, v } = duel(4, 'archer');
    const far = bare(b.add('far', 11.8, 0));
    b.cast(p, 0, v);
    b.run(1);
    expect(lost(v)).toBeCloseTo(14 * 1.6);
    expect(lost(far)).toBeCloseTo(14 * 1.6 * 1.2);
  });

  it('Fireball blasts 2 m for 140% and burns 30% over 3 seconds', () => {
    const { b, p, v } = duel(8.8, 'mage');
    const beside = b.add('n', 8.8, 1.9);
    b.cast(p, 0, v);
    b.run(0.8);
    expect(lost(beside)).toBeGreaterThan(0);
    b.run(4);
    expect(lost(v)).toBeCloseTo(16 * 1.7);
  });
});

describe('found skills', () => {
  it('Fire Bomb: 200% within 3.4 m of a spot up to 8 m away', () => {
    const { b, p, v, hit } = withSkill('fireBomb', 11);
    b.cast(p, 1, { x: 20, z: 0 });
    b.run(1);
    expect(lost(v)).toBeCloseTo(hit * 2);
    expect(lost(p)).toBe(0);
  });

  it('Lightning: three strikes within a second, 180% together', () => {
    const { b, p, v, hit } = withSkill('lightning', 7);
    b.cast(p, 1, v);
    b.run(0.4);
    expect(lost(v)).toBeCloseTo(hit * 0.6);
    b.run(0.7);
    expect(lost(v)).toBeCloseTo(hit * 1.8);
  });

  it('Frost Beam: 150% along 9.5 m, slows by half for 2 seconds', () => {
    const { b, p, v, hit } = withSkill('frostBeam', 9);
    b.attack(p, v, 0);
    p.aim = { x: 9, z: 0 };
    b.cast(p, 1, v);
    b.run(1.6);
    expect(lost(v)).toBeCloseTo(hit * 1.5);
    expect(speedOf(v, b.arena.time)).toBeCloseTo(2.2);
    expect(speedOf(p, 0.5)).toBeLessThan(2);
    b.run(2);
    expect(speedOf(v, b.arena.time)).toBeCloseTo(4.4);
  });

  it('Poison Ring: 80% out to 7.5 m, and a cloud for 80% more', () => {
    const { b, p, v, hit } = withSkill('poisonRing', 7.4);
    const near = bare(b.add('n', 1, 0));
    near.maxHealth = near.health = 1000;
    b.cast(p, 1, p);
    b.run(1.5, () => (near.x = 1));
    expect(lost(v)).toBeCloseTo(hit * 0.8);
    b.run(4, () => (near.x = 1));
    expect(lost(near)).toBeCloseTo(hit * 1.6);
    expect(lost(v)).toBeCloseTo(hit * 0.8);
  });

  it('Ground Slam: 100% within 3 m, pushes and stuns for a second', () => {
    const { b, p, v, hit } = withSkill('groundSlam', 3);
    b.cast(p, 1, p);
    b.run(0.4);
    expect(lost(v)).toBeCloseTo(hit);
    expect(speedOf(v, b.arena.time)).toBe(0);
    b.run(1);
    expect(v.x).toBeGreaterThan(4.5);
    expect(speedOf(v, b.arena.time)).toBeGreaterThan(0);
  });

  it('Blink: 5 m at once', () => {
    const { b, p } = withSkill('blink', 30);
    b.cast(p, 1, { x: 9, z: 0 });
    expect(p.x).toBeCloseTo(5);
  });

  it('Stone Shield: absorbs 30% of full health for 4 seconds', () => {
    const { b, p, v } = withSkill('stoneShield', 5);
    b.cast(p, 1, p);
    hurt(b.arena, p, 60, { type: 'physical', by: v });
    expect(lost(p)).toBe(0);
    hurt(b.arena, p, 10, { type: 'physical', by: v });
    expect(lost(p)).toBe(4);
    const again = withSkill('stoneShield', 5);
    again.b.cast(again.p, 1, again.p);
    again.b.run(4.1);
    hurt(again.b.arena, again.p, 10, { type: 'physical', by: again.v });
    expect(lost(again.p)).toBe(10);
  });

  it('Mend: 30% over 4 seconds, and a hit stops it', () => {
    const { b, p, v } = withSkill('mend', 5);
    p.health = 50;
    b.cast(p, 1, p);
    b.run(5);
    expect(p.health).toBeCloseTo(50 + 66, 0);
    b.run(14);
    p.health = 50;
    b.cast(p, 1, p);
    b.run(2);
    hurt(b.arena, p, 1, { type: 'physical', by: v });
    b.run(3);
    expect(p.health).toBeCloseTo(49 + 33, 0);
  });

  it('Grappling Hook: 60% and pulls the first target within 8 m close', () => {
    const { b, p, v, hit } = withSkill('grapplingHook', 7.5);
    const behind = b.add('h', 7.9, 0);
    b.cast(p, 1, v);
    b.run(1);
    expect(lost(v)).toBeCloseTo(hit * 0.6);
    expect(distance(p.x, p.z, v.x, v.z)).toBeLessThan(1.5);
    expect(lost(behind)).toBe(0);
  });

  it('Call Hound: bites others for 40% during 8 seconds, never its owner', () => {
    const { b, p, v, hit } = withSkill('callHound', 4);
    b.cast(p, 1, v);
    expect(b.view(p).monsters).toMatchObject([{ kind: 'hound', ally: true }]);
    expect(b.view(v).monsters).toMatchObject([{ kind: 'hound', ally: false }]);
    b.run(7.9);
    const bites = lost(v) / (hit * 0.4);
    expect(bites).toBeGreaterThan(2);
    expect(bites).toBeCloseTo(Math.round(bites));
    expect(lost(p)).toBe(0);
    b.run(0.3);
    expect(b.arena.monsters.size).toBe(0);
  });

  it('Walking Bomb: walks off and blasts 3 m for 220% after 3 seconds', () => {
    const { b, p, v, hit } = withSkill('walkingBomb', 8);
    b.cast(p, 1, v);
    b.run(2.9);
    expect(lost(v)).toBe(0);
    b.run(0.3);
    expect(lost(v)).toBeCloseTo(hit * 2.2);
    expect(lost(p)).toBe(0);
  });
});

describe('ultimates', () => {
  it('Skyfall: leaps up to 8 m, 350% within 4 m and a stun', () => {
    const { b, p, v, hit } = withUltimate('skyfall', 11.5);
    b.cast(p, 3, v);
    b.run(0.8);
    expect(p.x).toBeCloseTo(8);
    expect(lost(v)).toBeCloseTo(hit * 3.5);
    expect(speedOf(v, b.arena.time)).toBe(0);
    expect(p.ready[3]).toBeCloseTo(45);
  });

  it('Thunderstorm: five bolts of 60% on everyone within 6 m', () => {
    const { b, p, v, hit } = withUltimate('thunderstorm', 6);
    const far = b.add('far', 9, 0);
    b.cast(p, 3, p);
    b.run(6);
    expect(lost(v)).toBeCloseTo(hit * 0.6 * 5);
    expect(lost(far)).toBe(0);
  });

  it('Berserk: 40% faster, 30% harder, no slow or stun for 8 seconds', () => {
    const { b, p, v } = withUltimate('berserk', 1.5);
    b.cast(p, 3, p);
    hurt(b.arena, p, 1, { type: 'physical', by: v, slow: 2, stun: 2 });
    expect(speedOf(p, b.arena.time)).toBeCloseTo(4.4 * 1.4);
    b.attack(p, v, 0.4);
    expect(lost(v)).toBeCloseTo(12 * 1.25 * 1.3);
    b.run(8);
    expect(speedOf(p, b.arena.time)).toBeCloseTo(4.4);
  });
});

describe('items', () => {
  const hitFor = (items: Parameters<Bench['give']>[1]['items'], seconds = 0.4) => {
    const { b, p, v } = duel(1.5);
    b.give(p, { items });
    b.attack(p, v, seconds);
    return { b, p, v };
  };

  it('Forged Steel adds 20% to basic attacks', () => expect(lost(hitFor(['forgedSteel']).v)).toBeCloseTo(14.4));

  it('Hound Fang bleeds 15% more over 3 seconds', () => {
    const { b, v } = hitFor(['houndFang']);
    b.run(4);
    expect(lost(v)).toBeCloseTo(12 * 1.15);
  });

  it('Storm Core jumps to two more targets on the fifth hit', () => {
    const { b, p, v } = duel(1.5);
    b.give(p, { items: ['stormCore'] });
    const others = [b.add('x', 5, 0), b.add('y', 5, 1), b.add('w', 5, 2.5)].map(bare);
    b.run(3, () => {
      v.x = 1.5;
      b.arena.input(p, { q: 1, mx: 0, mz: 0, ax: 2, az: 0, attack: true });
    });
    expect(others.map(lost)).toEqual([6, 6, 0]);
  });

  it('Blood Charm adds 20% health, Wind Cloak 12% speed', () => {
    const { b, p } = duel(5);
    b.give(p, { items: ['bloodCharm'] });
    expect(p.maxHealth).toBe(264);
    p.worn = [null, 'windCloak', null];
    expect(speedOf(p, 0)).toBeCloseTo(4.4 * 1.12);
  });

  it('Thorn Mail returns 15% to attackers within 2 m, who can die of it', () => {
    const { b, p, v } = duel(1.5);
    b.give(v, { items: ['thornMail'] });
    p.health = 1;
    b.attack(p, v, 0.4);
    expect(b.money).toEqual(['kill v p']);
    const far = duel(8, 'archer');
    far.b.give(far.v, { items: ['thornMail'] });
    far.b.attack(far.p, far.v, 0.7);
    expect([lost(far.v) > 0, lost(far.p)]).toEqual([true, 0]);
  });

  it('Swift Charm shortens cooldowns by 15%', () => {
    const { b, p } = duel(5);
    b.give(p, { items: ['swiftCharm'] });
    b.cast(p, 0, { x: 5, z: 0 });
    expect(p.ready[0]).toBeCloseTo(6 * 0.85);
  });

  it('Vigor Charm heals 2% a second after five calm seconds', () => {
    const { b, p, v } = duel(5);
    b.give(p, { items: ['vigorCharm'] });
    hurt(b.arena, p, 100, { type: 'physical', by: v });
    b.run(4.9);
    expect(lost(p)).toBe(100);
    b.run(10.1);
    expect(lost(p)).toBeCloseTo(100 - 44, 0);
  });

  it('a new item replaces the worn one, which falls to the ground', () => {
    const { b, p } = duel(5);
    b.give(p, { items: ['forgedSteel'] });
    b.arena.loot.set(900, { id: 900, ref: { kind: 'item', id: 'stormCore' }, x: 0.5, z: 0, expires: Infinity, inside: [], from: '', amount: 0n });
    b.arena.pick(p, 900);
    expect(p.worn[0]).toBe('stormCore');
    expect([...b.arena.loot.values()].map((l) => l.ref)).toEqual([{ kind: 'item', id: 'forgedSteel' }]);
  });
});

describe('who gets the kill', () => {
  it('a burn counts for the mage, but falls to the ground once the mage has left', () => {
    for (const gone of [false, true]) {
      const { b, p, v } = duel(6, 'mage');
      b.cast(p, 0, v);
      b.run(0.8);
      if (gone) b.arena.remove(p, 'extracted');
      v.health = 1;
      b.run(1);
      expect(b.money).toEqual([gone ? 'fall v' : 'kill p v']);
    }
  });

  it('pets and poison count for their owner', () => {
    const { b, p, v } = withSkill('callHound', 3);
    v.health = 1;
    b.cast(p, 1, v);
    b.run(4);
    expect(b.money).toEqual(['kill p v']);
    expect(p.immortalUntil).toBe(0);
  });
});

describe('monsters', () => {
  it('a zombie walks up and strikes, and gives up on someone far away', () => {
    const b = new Bench();
    const p = b.add('p', 6, 0);
    const m = b.monster('zombie', 0, 0);
    b.run(4);
    expect(lost(p)).toBeGreaterThan(0);
    p.x = 40;
    b.run(8);
    expect(distance(m.x, m.z, 0, 0)).toBeLessThan(1);
  });

  it('an elite does not flinch, a stun still stops it', () => {
    const b = new Bench();
    const p = b.add('p', 1.5, 0);
    const m = b.monster('elite', 0, 0);
    b.run(0.2);
    expect(m.pose).toBe('wind');
    hurt(b.arena, m, 10, { type: 'physical', by: p });
    expect(m.pose).toBe('wind');
    hurt(b.arena, m, 10, { type: 'physical', by: p, stun: 1 });
    b.run(0.7);
    expect([m.pose, lost(p)]).toEqual(['idle', 0]);
  });

  it('a bloater swells, bursts, poisons the ground and hurts other monsters', () => {
    const b = new Bench();
    const p = bare(b.add('p', 1.5, 0));
    b.monster('bloater', 0, 0);
    const other = b.monster('zombie', -1.5, 0);
    other.rest = 99;
    b.run(1);
    expect(lost(p)).toBe(0);
    b.run(0.4);
    expect(lost(p)).toBe(45);
    expect(lost(other)).toBeGreaterThanOrEqual(45);
    const [x, z] = [p.x, p.z];
    b.run(1.2, () => Object.assign(p, { x: 1, z: 0 }));
    expect(lost(p)).toBeGreaterThan(45);
    expect([x, z]).not.toEqual([1, 0]);
  });

  it('a hound circles, then lunges and bites', () => {
    const b = new Bench();
    const p = bare(b.add('p', 0, 0));
    b.monster('hound', 5, 0).rest = 1;
    b.run(0.9);
    expect(lost(p)).toBe(0);
    b.run(2);
    expect(lost(p)).toBeGreaterThanOrEqual(13);
  });

  it('the boss warns, slams and stuns, calls zombies, and blasts three seconds after death', () => {
    const b = new Bench();
    const p = bare(b.add('p', 3, 0));
    p.maxHealth = p.health = 5000;
    const m = b.monster('boss', 0, 0);
    b.run(0.3);
    expect(b.view(p).events.map((e) => e.e)).toContain('warn');
    b.run(1);
    expect(lost(p)).toBeGreaterThanOrEqual(38);
    expect(p.stunUntil).toBeGreaterThan(b.arena.time - 1);
    hurt(b.arena, m, 600, { type: 'physical', by: p });
    b.run(1);
    expect([...b.arena.monsters.values()].filter((n) => n.type === 'zombie')).toHaveLength(3);
    hurt(b.arena, m, 9999, { type: 'physical', by: p });
    const drops = [...b.arena.loot.values()].map((l) => l.ref.kind).sort();
    expect(drops).toEqual(['item', 'ultimate']);
    for (const n of b.arena.monsters.values()) b.arena.monsters.delete(n.id);
    b.arena.clouds = [];
    Object.assign(p, { x: m.x + 2, z: m.z });
    const before = lost(p);
    b.run(2.8);
    expect(lost(p)).toBe(before);
    b.run(0.4);
    expect(lost(p)).toBe(before + 70);
  });

  it('flags show stuns, burns and shields to those nearby', () => {
    const { b, p, v } = withSkill('stoneShield', 3);
    b.cast(p, 1, p);
    hurt(b.arena, p, 1, { type: 'physical', by: v, stun: 1, slow: 1 });
    expect(b.view(v).players[0].flags).toBe(FLAG.shield | FLAG.stunned | FLAG.slowed | FLAG.cursed);
  });
});
