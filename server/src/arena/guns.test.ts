import { CLASSES, GUNS, distance, type ClassId, type GunId } from '@arena/shared';
import { describe, expect, it } from 'vitest';
import { speedOf } from './stats.ts';
import { Bench, bare, lost } from './testkit.ts';

/** A shooter with a loaded gun and a very healthy target to the right. */
function range(gun: GunId, x: number, cls: ClassId = 'warrior') {
  const b = new Bench();
  const p = b.add('p', 0, 0, cls);
  const v = bare(b.add('v', x, 0));
  v.maxHealth = v.health = 100_000;
  b.give(p, { items: [gun] });
  b.run(GUNS[gun].reload + 0.1);
  return { b, p, v };
}

describe('guns', () => {
  it('fire at their pace, and the magazine runs dry', () => {
    for (const [gun, seconds] of [['ak', 30 / 8], ['pistol', 10 / 3]] as const) {
      const { b, p, v } = range(gun, 2);
      expect(p.ammo).toBe(GUNS[gun].magazine);
      b.attack(p, v, 1);
      expect(Math.abs(GUNS[gun].magazine - p.ammo - 1 / GUNS[gun].pace)).toBeLessThanOrEqual(1);
      b.attack(p, v, seconds - 1);
      expect(p.ammo).toBeLessThanOrEqual(1);
      b.attack(p, v, 0.4);
      expect(p.ammo).toBe(0);
      b.run(0.2);
      expect(lost(v)).toBeCloseTo(GUNS[gun].magazine * GUNS[gun].damage);
    }
  });

  it('load by themselves when empty, and nothing fires until that is done', () => {
    for (const gun of ['ak', 'pistol'] as const) {
      const { b, p, v } = range(gun, 2);
      b.run(6, () => (v.x = 2));
      p.ammo = 1;
      b.attack(p, v, 0.1);
      const before = lost(v);
      b.attack(p, v, GUNS[gun].reload - 0.15);
      expect([lost(v), b.view(p).me.gun!.ammo]).toEqual([before, 0]);
      expect(b.view(p).me.gun!.loading).toBeGreaterThan(0);
      b.attack(p, v, 0.5);
      expect(lost(v)).toBeGreaterThan(before);
    }
  });

  it('load by themselves after two quiet seconds', () => {
    const { b, p, v } = range('ak', 2);
    b.attack(p, v, 0.5);
    const left = p.ammo;
    expect(left).toBeLessThan(30);
    b.run(1.7);
    expect([p.ammo, p.loadedAt]).toEqual([left, 0]);
    b.run(0.4);
    expect(p.loadedAt).toBeGreaterThan(0);
    b.run(2.5);
    expect(p.ammo).toBe(30);
  });

  it('do the same damage in every hand and grow by 5% a level', () => {
    for (const cls of ['warrior', 'archer', 'mage', 'assassin'] as const) {
      const { b, p, v } = range('pistol', 5, cls);
      v.a = -Math.PI / 2;
      b.attack(p, v, 0.05);
      b.run(0.3);
      expect(lost(v)).toBeCloseTo(11);
      p.level = 3;
      b.attack(p, v, 0.05);
      b.run(0.3);
      expect(lost(v)).toBeCloseTo(11 + 12.1);
    }
  });

  it('reach 11 m and 10 m', () => {
    for (const [gun, reach] of [['ak', 11], ['pistol', 10]] as const) {
      for (const [x, hit] of [[reach + 0.5, true], [reach + 0.9, false]] as const) {
        const { b, p, v } = range(gun, x);
        b.attack(p, v, 0.05);
        b.run(0.6);
        expect(lost(v) > 0).toBe(hit);
      }
    }
  });

  it('spread with a long burst for the AK, never for the pistol', () => {
    const angles = (gun: GunId) => {
      const { b, p } = range(gun, -9);
      const off: number[] = [];
      b.run(3, () => {
        b.arena.input(p, { q: 1, mx: 0, mz: 0, ax: 9, az: 0, attack: true });
        for (const s of b.arena.shots) if (!off.includes(s.a)) off.push(s.a);
      });
      return off.map((a) => Math.abs(a - Math.PI / 2));
    };
    const ak = angles('ak');
    expect(ak[0]).toBeCloseTo(0);
    expect(Math.max(...ak.slice(0, 4))).toBeLessThan(0.05);
    expect(Math.max(...ak.slice(12))).toBeGreaterThan(0.08);
    expect(Math.max(...ak)).toBeLessThanOrEqual(0.17);
    expect(Math.max(...angles('pistol'))).toBeCloseTo(0);
  });

  it('leave class skills and their damage alone', () => {
    const { b, p, v } = range('ak', 5, 'archer');
    b.cast(p, 0, v);
    b.run(1);
    expect(lost(v)).toBeCloseTo(CLASSES.archer.stats.physical * 1.6);
  });

  it('keep the passive of the class: the warrior heals, the archer hits harder from afar', () => {
    const { b, p, v } = range('pistol', 3);
    p.health = 100;
    b.attack(p, v, 0.05);
    b.run(0.3);
    expect(p.health).toBeCloseTo(100 + 11 * 0.05);
    const far = range('pistol', 8, 'archer');
    far.b.attack(far.p, far.v, 0.05);
    far.b.run(0.4);
    expect(lost(far.v)).toBeCloseTo(11 * 1.2);
  });

  it('still let their owner walk and cast while loading', () => {
    const { b, p, v } = range('ak', 5);
    p.ammo = 0;
    b.run(0.1);
    expect(p.loadedAt).toBeGreaterThan(0);
    expect(speedOf(p, b.arena.time)).toBeCloseTo(4.4);
    b.cast(p, 0, v);
    b.run(0.5);
    expect(p.x).toBeGreaterThan(3);
    expect(p.loadedAt).toBeGreaterThan(0);
  });

  it('are picked up empty, so swapping two of them is no way around loading', () => {
    const { b, p, v } = range('ak', 2);
    b.arena.loot.clear();
    b.arena.loot.set(9000, { id: 9000, ref: { kind: 'item', id: 'pistol' }, x: p.x, z: p.z, expires: 99, inside: [], from: '', amount: 0n });
    b.arena.pick(p, 9000);
    expect([p.worn[0], p.ammo]).toEqual(['pistol', 0]);
    b.attack(p, v, 1.3);
    expect(lost(v)).toBe(0);
    b.attack(p, v, 0.5);
    expect(lost(v)).toBeGreaterThan(0);
    expect([...b.arena.loot.values()].some((l) => l.ref.kind === 'item' && l.ref.id === 'ak' && distance(l.x, l.z, 0, 0) < 1)).toBe(true);
  });

  it('do not push a target away', () => {
    const { b, p, v } = range('ak', 3);
    b.attack(p, v, 3.5);
    expect(v.x).toBeLessThan(4.6);
  });
});
