import { CLASSES, HEAVY, MONSTERS, distance, type ClassId, type ItemId } from '@arena/shared';
import { describe, expect, it } from 'vitest';
import { hurt } from './damage.ts';
import { speedOf, statsOf } from './stats.ts';
import { Bench, bare, lost } from './testkit.ts';

/** Somebody to hit at a distance to the right, with a lot of health and the usual armor. */
function pair(x: number, cls: ClassId = 'warrior', items: ItemId[] = []) {
  const b = new Bench();
  const p = b.add('p', 0, 0, cls);
  const v = b.add('v', x, 0);
  v.maxHealth = v.health = 100_000;
  // Looks at the attacker, so nobody is behind it.
  v.a = -Math.PI / 2;
  b.give(p, { items });
  return { b, p, v };
}
/** Holds the attack for some seconds against a target that never moves and never turns. */
function dps({ b, p, v }: ReturnType<typeof pair>, seconds: number) {
  const { x, a } = v;
  b.run(seconds, () => {
    Object.assign(v, { x, z: 0, vx: 0, vz: 0, a });
    b.arena.input(p, { q: 1, mx: 0, mz: 0, ax: x, az: 0, attack: true });
  });
  return lost(v) / seconds;
}

describe('armor and resistance', () => {
  it('take a share off physical and magic damage, each off its own', () => {
    const { b, p, v } = pair(3);
    for (const [type, guard] of [['physical', 20], ['magic', 10]] as const) {
      const before = lost(v);
      hurt(b.arena, v, 120, { type, by: p });
      expect(lost(v) - before).toBeCloseTo((120 * 100) / (100 + guard));
    }
  });

  it('come from coats, are pierced by class and charm, and never go below nothing', () => {
    const after = (cls: ClassId, items: ItemId[], worn: ItemId[], type: 'physical' | 'magic') => {
      const { b, p, v } = pair(3, cls, items);
      b.give(v, { items: worn });
      v.maxHealth = v.health = 1000;
      hurt(b.arena, v, 100, { type, by: p });
      return lost(v);
    };
    expect(after('warrior', [], ['leatherCoat'], 'physical')).toBeCloseTo(100 / 1.4);
    expect(after('warrior', [], ['leatherCoat'], 'magic')).toBeCloseTo(100 / 1.1);
    expect(after('warrior', [], ['runedCoat'], 'magic')).toBeCloseTo(100 / 1.35);
    expect(after('warrior', ['piercingCharm'], ['leatherCoat'], 'physical')).toBeCloseTo(100 / 1.2);
    expect(after('assassin', [], [], 'physical')).toBeCloseTo(100 / 1.1);
    expect(after('assassin', ['piercingCharm'], [], 'physical')).toBeCloseTo(100);
    expect(after('warrior', ['piercingCharm'], [], 'magic')).toBeCloseTo(100);
  });

  it('belong to monsters too', () => {
    for (const kind of ['zombie', 'hound', 'elite', 'bloater', 'boss'] as const) {
      const b = new Bench();
      const p = b.add('p', 9, 9);
      const m = b.monster(kind, 0, 0);
      hurt(b.arena, m, 50, { type: 'physical', by: p });
      const first = lost(m);
      expect(first, kind).toBeCloseTo(5000 / (100 + MONSTERS[kind].armor));
      m.health = m.maxHealth;
      hurt(b.arena, m, 50, { type: 'magic', by: p });
      expect(lost(m), kind).toBeCloseTo(5000 / (100 + MONSTERS[kind].resist));
    }
  });
});

describe('numbers a player reads about its fighter', () => {
  it('start with the class, and grow with level, gear and skills', () => {
    const b = new Bench();
    const p = b.add('p', 0, 0, 'assassin');
    expect(statsOf(p, 0)).toEqual(CLASSES.assassin.stats);
    b.give(p, { level: 3, items: ['greatsword', 'runedCoat', 'piercingCharm'], found: ['warCry'] });
    b.cast(p, 1, p);
    const s = statsOf(p, b.arena.time);
    expect(s).toMatchObject({ armor: 10, resist: 35, armorPierce: 30, resistPierce: 20 });
    expect([s.physical, s.magic, s.speed]).toEqual([expect.closeTo(12.1), expect.closeTo(8.8), expect.closeTo(1.35 / 1.1)]);
  });

  it('reach only their owner', () => {
    const b = new Bench();
    const [p, q] = [b.add('p', 0, 0), b.add('q', 3, 0)];
    b.give(q, { found: ['mend'], upgrades: 2 });
    expect(b.view(p).me.stats.physical).toBe(12);
    expect(b.view(q).me.upgrades).toEqual([0, 2, 2, 2]);
    const seen = JSON.stringify(b.view(p).players);
    for (const secret of ['stats', 'upgrades', 'armor', 'found', 'skills']) expect(seen).not.toContain(secret);
  });
});

describe('attack speed', () => {
  it('adds up from Frenzy Charm and War Cry, for daggers, guns and heavy weapons alike', () => {
    for (const [cls, weapon] of [['warrior', null], ['assassin', null], ['mage', 'ak'], ['archer', 'greatsword']] as const) {
      const blows = (items: ItemId[], cry: boolean) => {
        const d = pair(1.5, cls, weapon ? [weapon, ...items] : items);
        d.b.give(d.p, { found: ['warCry'] });
        d.b.run(3);
        d.p.hasteUntil = cry ? Infinity : 0;
        d.p.ammo = 1e6;
        return dps(d, 20);
      };
      const usual = blows([], false);
      expect(blows(['frenzyCharm'], false) / usual, cls).toBeCloseTo(1.2, 1);
      expect(blows(['frenzyCharm'], true) / usual, cls).toBeCloseTo(1.55, 1);
    }
  });
});

describe('the assassin', () => {
  it('stabs only the nearest target in front, within 1.7 m', () => {
    const { b, p, v } = pair(2, 'assassin');
    const [near, behind] = [bare(b.add('n', 1.2, 0.3)), b.add('h', -1, 0)];
    bare(v);
    near.a = -Math.PI / 2;
    b.attack(p, v, 0.38);
    expect([lost(near), lost(v), lost(behind)]).toEqual([11, 0, 0]);
    b.arena.remove(near, 'extracted');
    v.x = 2.05;
    b.attack(p, v, 0.4);
    expect(lost(v)).toBeCloseTo(11);
    const far = pair(2.3, 'assassin');
    far.b.attack(far.p, far.v, 0.4);
    expect(lost(far.v)).toBe(0);
  });

  it('hits 25% harder from behind, also with a skill, but not from the side', () => {
    for (const [facing, more] of [[Math.PI / 2, 1.25], [-Math.PI / 2, 1], [0, 1]] as const) {
      const { b, p, v } = pair(1.2, 'assassin');
      bare(v).a = facing;
      hurt(b.arena, v, 100, { type: 'physical', by: p });
      expect(lost(v)).toBeCloseTo(100 * more);
      const w = pair(1.2, 'warrior');
      w.v.a = facing;
      hurt(w.b.arena, w.v, 120, { type: 'physical', by: w.p });
      expect(lost(w.v)).toBeCloseTo(100);
    }
  });

  it('vanishes for 2 seconds, 30% faster, and nothing about it is sent to others', () => {
    const { b, p, v } = pair(6, 'assassin');
    expect(b.view(v).players.map((q) => q.id)).toEqual([p.id]);
    b.cast(p, 0, v);
    b.run(0.1);
    b.view(v);
    expect(speedOf(p, b.arena.time)).toBeCloseTo(4.4 * 1.3);
    expect(b.view(p).me.hidden).toBe(true);
    b.walk(p, 1, 0, 1.7);
    expect(JSON.stringify(b.view(v))).not.toContain(`"id":${p.id},`);
    expect(b.view(v).players).toEqual([]);
    b.run(0.3);
    expect(b.view(v).players.map((q) => q.id)).toEqual([p.id]);
    expect([speedOf(p, b.arena.time), p.ready[0]]).toEqual([expect.closeTo(4.4), expect.closeTo(8)]);
  });

  it('is seen again the moment it attacks or uses a skill, and for 1.5 seconds when it is hit', () => {
    for (const act of ['attack', 'cast', 'hit'] as const) {
      const { b, p, v } = pair(6, 'assassin');
      b.give(p, { found: ['mend'] });
      b.cast(p, 0, v);
      b.run(0.2);
      if (act === 'attack') b.attack(p, v, 0.05);
      if (act === 'cast') b.cast(p, 1, p);
      if (act === 'hit') hurt(b.arena, p, 1, { type: 'physical', by: v });
      expect(b.view(v).players, act).toHaveLength(1);
      expect(p.vanishUntil > b.arena.time, act).toBe(act === 'hit');
      b.run(1.55);
      expect(b.view(v).players, act).toHaveLength(act === 'hit' ? 0 : 1);
    }
  });

  it('adds 120% to the first basic hit until a second after vanishing, and only to that one', () => {
    for (const [wait, hits] of [[0.5, 2.2], [2.7, 2.2], [3.1, 1]] as const) {
      const { b, p, v } = pair(1.4, 'assassin');
      bare(v);
      b.cast(p, 0, v);
      b.run(wait);
      v.a = -Math.PI / 2;
      b.attack(p, v, 0.2);
      expect(lost(v), String(wait)).toBeCloseTo(11 * hits);
      v.a = -Math.PI / 2;
      b.attack(p, v, 0.42);
      expect(lost(v), String(wait)).toBeCloseTo(11 * (hits + 1));
    }
  });

  it('shakes off monsters, but stays on the map while it is the richest', () => {
    const b = new Bench();
    const [p, q] = [b.add('p', 0, 0, 'assassin'), b.add('q', 40, 0)];
    const m = b.monster('zombie', 5, 0);
    b.run(0.2);
    expect(m.target).toBe(p);
    b.arena.addMoney(p, 5n);
    b.cast(p, 0, { x: -5, z: 0 });
    b.run(0.2);
    expect(m.target).toBeNull();
    expect(b.view(q).shown).toMatchObject({ me: false, level: 1 });
  });
});

describe('weapons for two hands', () => {
  it('hit hard and slowly, the same in every hand', () => {
    for (const cls of ['warrior', 'archer', 'mage', 'assassin'] as const) {
      for (const id of ['greatsword', 'warhammer'] as const) {
        const { damage, pace, lands } = HEAVY[id];
        const { b, p, v } = pair(1.6, cls, [id]);
        bare(v);
        b.attack(p, v, lands - 0.05);
        expect(lost(v)).toBe(0);
        b.attack(p, v, 0.1);
        expect(lost(v), `${cls} ${id}`).toBeCloseTo(damage);
        Object.assign(v, { x: 1.6, vx: 0 });
        b.attack(p, v, pace - 0.1);
        expect(lost(v)).toBeCloseTo(damage);
        b.attack(p, v, 0.15);
        expect(lost(v)).toBeCloseTo(damage * 2);
      }
    }
  });

  it('the Greatsword sweeps half a circle of 2.8 m, the Warhammer a spot in front', () => {
    const who = (id: ItemId) => {
      const { b, p, v } = pair(3.1, 'warrior', [id]);
      const others = { side: b.add('s', 0.2, 2.6), behind: b.add('h', -1, 0), beyond: b.add('f', 3.9, 0) };
      b.attack(p, v, 0.7);
      return [v, others.side, others.behind, others.beyond].map((u) => lost(u) > 0);
    };
    expect(who('greatsword')).toEqual([true, true, false, false]);
    expect(who('warhammer')).toEqual([true, false, false, false]);
  });

  it('grow with the level, and leave skills and passives alone', () => {
    const { b, p, v } = pair(1.5, 'warrior', ['greatsword']);
    bare(v);
    b.give(p, { level: 5 });
    p.health = 100;
    b.attack(p, v, 0.5);
    expect(lost(v)).toBeCloseTo(36);
    expect(p.health).toBeCloseTo(100 + 36 * 0.05);
    b.run(1);
    const before = lost(v);
    Object.assign(v, { x: 2, vx: 0 });
    b.cast(p, 0, v);
    b.run(0.5);
    expect(lost(v) - before).toBeCloseTo(12 * 1.2 * 1.5);
  });

  it('stop at a stun in the middle of the blow', () => {
    const { b, p, v } = pair(1.5, 'warrior', ['warhammer']);
    b.attack(p, v, 0.3);
    hurt(b.arena, p, 1, { type: 'physical', by: v, stun: 0.5 });
    b.run(1);
    expect(lost(v)).toBe(0);
  });

  it('throw back: 1 m for the Warhammer', () => {
    const { b, p, v } = pair(1.5, 'warrior', ['warhammer']);
    b.attack(p, v, 0.05);
    b.run(1.3);
    expect(distance(v.x, v.z, 0, 0)).toBeCloseTo(2.5, 1);
  });
});

describe('Forged Steel', () => {
  it('makes basic attacks harder, not skills', () => {
    const { b, p, v } = pair(1.5, 'warrior', ['forgedSteel']);
    bare(v);
    b.attack(p, v, 0.3);
    expect(lost(v)).toBeCloseTo(14.4);
    const before = lost(v);
    Object.assign(v, { x: 2, vx: 0 });
    b.run(0.5);
    b.cast(p, 0, v);
    b.run(0.5);
    expect(lost(v) - before).toBeCloseTo(18);
  });
});
