import {
  CLASSES, FLAG, FOUND_SKILL_IDS, LAST, SKILLS, ULTIMATE_IDS, distance, upgradesOf, type FoundSkillId, type SkillId, type UltimateId,
} from '@arena/shared';
import { describe, expect, it } from 'vitest';
import { hurt } from './damage.ts';
import { dropFrom } from './loot.ts';
import { speedOf } from './stats.ts';
import { Bench, bare, lost } from './testkit.ts';

/** A warrior with a skill in the first slot or an ultimate, and a healthy target without armor. */
function holder(id: FoundSkillId | UltimateId, x: number, upgrades = 0) {
  const b = new Bench();
  const p = bare(b.add('p', 0, 0, 'warrior'));
  const v = bare(b.add('v', x, 0));
  const ultimate = (ULTIMATE_IDS as string[]).includes(id);
  b.give(p, ultimate ? { ultimate: id as UltimateId, level: 6, upgrades } : { found: [id as FoundSkillId], upgrades });
  v.maxHealth = v.health = 100_000;
  const slot = ultimate ? 3 : 1;
  const { most, gain } = upgradesOf(id);
  return {
    b, p, v,
    hit: CLASSES.warrior.stats[SKILLS[id].type ?? 'physical'] * (ultimate ? 1.25 : 1) * (1 + gain * Math.min(upgrades, most)),
    cast: (at: { x: number; z: number } = v) => b.cast(p, slot, at),
    wait: () => p.ready[slot] - b.arena.time,
  };
}
/** Runs while the target stays where it is. */
const hold = ({ b, v }: ReturnType<typeof holder>, seconds: number, also?: () => void) => {
  const { x, z } = v;
  b.run(seconds, () => {
    Object.assign(v, { x, z, vx: 0, vz: 0 });
    also?.();
  });
};

describe('new skills', () => {
  it('Life Drain: 140% over 2 seconds, and half of it heals', () => {
    const d = holder('lifeDrain', 6);
    d.p.health = 100;
    d.cast();
    d.b.run(1.05);
    expect(lost(d.v)).toBeCloseTo(d.hit * 0.7);
    d.b.run(1.2);
    expect(lost(d.v)).toBeCloseTo(d.hit * 1.4);
    expect(d.p.health).toBeCloseTo(100 + d.hit * 0.7);
  });

  it('Life Drain breaks beyond 9 m, and is not used up without a target', () => {
    const d = holder('lifeDrain', 6);
    d.cast();
    d.b.run(1.05);
    d.v.x = 9.6;
    d.b.run(0.3);
    d.v.x = 6;
    d.b.run(2);
    expect(lost(d.v)).toBeCloseTo(d.hit * 0.7);
    const none = holder('lifeDrain', 8.5);
    none.cast();
    expect(none.p.ready[1]).toBe(0);
    expect(none.b.view(none.p).notices).toEqual([{ n: 'refused', why: 'noTarget' }]);
  });

  it('Withering Curse: 90% within 2.5 m, and 20 less armor and resistance for 5 seconds', () => {
    const d = holder('witheringCurse', 8);
    d.v.cursedUntil = 0;
    d.cast();
    d.b.run(0.4);
    expect(lost(d.v)).toBeCloseTo((d.hit * 0.9) / 1.1);
    const taken = () => {
      const before = lost(d.v);
      hurt(d.b.arena, d.v, 120, { type: 'physical', by: d.p });
      return lost(d.v) - before;
    };
    expect(taken()).toBeCloseTo(120);
    expect(d.b.view(d.p).players[0].flags & FLAG.cursed).toBeTruthy();
    d.b.run(5);
    expect(taken()).toBeCloseTo(100);
  });

  it('Rolling Boulder: rolls 10 m over everybody for 170% and throws them 1.5 m', () => {
    const d = holder('rollingBoulder', 4);
    const [far, side, past] = [bare(d.b.add('f', 9.5, 0)), bare(d.b.add('s', 6, 1.2)), bare(d.b.add('t', 11.6, 0))];
    d.cast();
    d.b.run(2);
    expect(lost(d.v)).toBeCloseTo(d.hit * 1.7);
    expect([lost(far), lost(side)]).toEqual([expect.closeTo(d.hit * 1.7), expect.closeTo(d.hit * 1.7)]);
    expect(lost(past)).toBe(0);
    expect(d.v.x).toBeCloseTo(5.5, 1);
  });

  it('Bear Trap: 150% and 1.5 seconds without walking for the first to step in, seen only from close by', () => {
    const d = holder('bearTrap', 5);
    d.cast();
    d.p.x = -2;
    d.b.run(0.5);
    expect(d.b.view(d.p).traps).toMatchObject([{ x: 0, z: 0, mine: true }]);
    expect(d.b.view(d.v).traps).toEqual([]);
    d.v.x = 2.9;
    expect(d.b.view(d.v).traps).toMatchObject([{ mine: false }]);
    d.b.walk(d.v, -1, 0, 0.9);
    expect(lost(d.v)).toBeCloseTo(d.hit * 1.5);
    expect(speedOf(d.v, d.b.arena.time)).toBe(0);
    expect(d.v.x).toBeCloseTo(0.6, 0);
    d.b.attack(d.v, d.p, 0.3);
    expect(lost(d.p)).toBeGreaterThan(0);
    d.b.run(1.2);
    expect(speedOf(d.v, d.b.arena.time)).toBeGreaterThan(0);
    expect(d.b.arena.traps).toEqual([]);
  });

  it('Bear Trap lies for 40 seconds, catches monsters, spares its owner and the immortal, and there is one at a time', () => {
    const d = holder('bearTrap', 30);
    d.cast();
    d.b.run(1);
    expect(lost(d.p)).toBe(0);
    const safe = d.b.add('safe', 0.1, 0, 'mage', true);
    d.b.run(0.2);
    expect([lost(safe), d.b.arena.traps.length]).toEqual([0, 1]);
    d.b.arena.remove(safe, 'extracted');
    const m = d.b.monster('zombie', 0.2, 0);
    d.b.run(0.1);
    expect(lost(m)).toBeCloseTo(d.hit * 1.5);
    d.b.arena.monsters.clear();
    d.b.run(14);
    d.cast();
    d.b.run(39);
    expect(d.b.arena.traps).toHaveLength(1);
    d.cast();
    expect(d.b.arena.traps).toHaveLength(1);
    d.b.run(40.1);
    expect(d.b.arena.traps).toHaveLength(0);
  });

  it('Whirling Blades: 45% each second within 2.2 m for 5 seconds', () => {
    const d = holder('whirlingBlades', 2.5);
    const far = bare(d.b.add('f', 0, 2.8));
    d.cast();
    expect(d.b.view(d.v).players.find((q) => q.id === d.p.id)!.flags & FLAG.blades).toBeTruthy();
    hold(d, 7);
    expect(lost(d.v)).toBeCloseTo(d.hit * 0.45 * 5);
    expect([lost(far), d.p.blades]).toEqual([0, null]);
  });

  it('War Cry: 35% faster attacks for 5 seconds', () => {
    const d = holder('warCry', 1.5);
    d.cast();
    expect(d.b.view(d.p).me.stats.speed).toBeCloseTo(2.7);
    d.b.run(5.1);
    expect(d.b.view(d.p).me.stats.speed).toBeCloseTo(2);
  });

  it('Earthsplitter: 320% along 12 m, 1.2 m to each side, and 1.2 seconds of stun', () => {
    const d = holder('earthsplitter', 11.9);
    const [side, wide, behind] = [d.b.add('s', 5, 1.5), d.b.add('w', 5, 2), d.b.add('h', -1.5, 0)].map(bare);
    d.cast();
    d.b.run(0.5);
    expect([lost(d.v), lost(side)]).toEqual([expect.closeTo(d.hit * 3.2), expect.closeTo(d.hit * 3.2)]);
    expect([lost(wide), lost(behind), speedOf(d.v, d.b.arena.time)]).toEqual([0, 0, 0]);
    d.b.run(1.2);
    expect(speedOf(d.v, d.b.arena.time)).toBeGreaterThan(0);
  });

  it('Meteor Shower: eight meteors within 4 seconds, the first in the middle, all within 5 m', () => {
    const d = holder('meteorShower', 10);
    d.cast({ x: 30, z: 0 });
    const falls: { x: number; z: number }[] = [];
    let first = 0;
    hold(d, 4.3, () => {
      for (const { event } of d.b.arena.events) if (event.e === 'blast' && event.what === 'meteor') falls.push(event);
      if (falls.length === 1 && !first) first = lost(d.v);
      d.b.arena.events = [];
    });
    expect(falls).toHaveLength(8);
    expect(falls[0]).toMatchObject({ x: 10, z: expect.closeTo(0) });
    expect(first).toBeCloseTo(d.hit * 0.9);
    for (const f of falls) expect(distance(f.x, f.z, 10, 0)).toBeLessThanOrEqual(5);
    expect(lost(d.v) / (d.hit * 0.9)).toBeCloseTo(Math.round(lost(d.v) / (d.hit * 0.9)));
  });

  it('Gravity Well: drags to the middle for 2.5 seconds, then blasts 3 m for 250%', () => {
    const d = holder('gravityWell', 11);
    d.cast({ x: 7, z: 0 });
    d.b.run(1.5);
    expect(d.v.x).toBeLessThan(9);
    expect(lost(d.v)).toBe(0);
    d.b.run(1.5);
    expect(lost(d.v)).toBeCloseTo(d.hit * 2.5);
    // Whoever runs at once gets out.
    const away = holder('gravityWell', 9);
    away.cast({ x: 7, z: 0 });
    away.b.walk(away.v, 1, 0, 3.2);
    expect(lost(away.v)).toBe(0);
  });

  it('pull, hold, slow and curse neither the immortal nor the boss', () => {
    const b = new Bench();
    const p = b.add('p', 0, 0);
    b.give(p, { level: 6, ultimate: 'gravityWell', found: ['witheringCurse', 'bearTrap'], upgrades: 3 });
    const v = b.add('v', 5, 0, 'mage', true);
    const boss = b.monster('boss', 9, 0);
    boss.rest = 99;
    boss.stunUntil = 0;
    b.cast(p, 3, { x: 7, z: 0 });
    b.run(0.6);
    b.cast(p, 1, { x: 6, z: 0 });
    b.run(1);
    expect([v.x, v.vx, v.cursedUntil, v.slowUntil, v.rootUntil, lost(v)]).toEqual([5, 0, 0, 0, 0, 0]);
    hurt(b.arena, boss, 1, { type: 'physical', by: p, root: 2, slow: 2, stun: 2, push: 3 });
    expect([boss.rootUntil, boss.slowUntil, boss.stunUntil, boss.vx]).toEqual([0, 0, 0, 0]);
  });
});

describe('upgrades', () => {
  it('add 20% and take 5% off the cooldown each time, 25% and 10% for ultimates', () => {
    for (const id of [...FOUND_SKILL_IDS, ...ULTIMATE_IDS]) {
      const { most, sooner } = upgradesOf(id);
      for (let times = 0; times < most; times++) {
        const d = holder(id, 3, times);
        d.cast();
        expect(d.wait(), `${id} ${times}`).toBeCloseTo(SKILLS[id].cooldown * (1 - sooner * times));
      }
    }
    for (const times of [0, 1, 2]) {
      const bomb = holder('fireBomb', 5, times);
      bomb.cast();
      bomb.b.run(1);
      expect(lost(bomb.v)).toBeCloseTo(8 * 2 * (1 + 0.2 * times));
      const shield = holder('stoneShield', 5, times);
      shield.cast();
      expect(shield.p.shield).toBeCloseTo(220 * 0.3 * (1 + 0.2 * times));
      const mend = holder('mend', 5, times);
      mend.p.health = 1;
      mend.cast();
      mend.b.run(5);
      expect(mend.p.health).toBeCloseTo(1 + 66 * (1 + 0.2 * times), 0);
      const blink = holder('blink', 30, times);
      blink.cast();
      expect(blink.p.x).toBeCloseTo(5 * (1 + 0.2 * times));
    }
    const crash = holder('skyfall', 8, 1);
    crash.cast();
    crash.b.run(0.8);
    expect(lost(crash.v)).toBeCloseTo(12 * 1.25 * 3.5 * 1.25);
  });

  it('make smoke, War Cry and Berserk last longer', () => {
    const smoke = holder('smokeScreen', 5, 2);
    smoke.cast();
    smoke.b.run(5.5);
    expect(smoke.b.arena.clouds).toHaveLength(1);
    smoke.b.run(0.2);
    expect(smoke.b.arena.clouds).toHaveLength(0);
    const cry = holder('warCry', 5, 1);
    cry.cast();
    expect(cry.p.hasteUntil).toBeCloseTo(6);
    const rage = holder('berserk', 5, 2);
    rage.cast();
    expect(rage.p.berserkUntil).toBeCloseTo(12);
  });
});

describe('the last upgrade', () => {
  it('Fire Bomb leaves burning ground: 20% a second for 3 seconds', () => {
    const d = holder('fireBomb', 5, 3);
    d.cast();
    hold(d, 1);
    expect(lost(d.v)).toBeCloseTo(d.hit * 2);
    hold(d, 3.5);
    expect(lost(d.v)).toBeCloseTo(d.hit * (2 + 0.2 * 3));
  });

  it('Lightning strikes five times', () => {
    const d = holder('lightning', 5, 3);
    d.cast();
    hold(d, 1.5);
    expect(lost(d.v)).toBeCloseTo(d.hit * 0.6 * 5);
  });

  it('Frost Beam freezes whoever stays in it for a second', () => {
    const d = holder('frostBeam', 5, 3);
    d.p.aim = { x: 5, z: 0 };
    d.cast();
    hold(d, 0.9);
    expect(d.v.stunUntil).toBe(0);
    hold(d, 0.4);
    expect(d.v.stunUntil).toBeGreaterThan(d.b.arena.time + 0.7);
  });

  it('Poison Ring leaves a cloud of 5 m', () => {
    for (const [times, share] of [[2, 1], [3, 2]] as const) {
      const d = holder('poisonRing', 4.8, times);
      d.cast(d.p);
      hold(d, 6);
      expect(lost(d.v)).toBeCloseTo(d.hit * 0.8 * share);
    }
  });

  it('Walking Bomb leaves poison: 15% a second for 4 seconds', () => {
    const d = holder('walkingBomb', 8, 3);
    d.cast();
    hold(d, 8);
    expect(lost(d.v)).toBeCloseTo(d.hit * (2.2 + 0.15 * 4));
  });

  it('Life Drain takes two', () => {
    const d = holder('lifeDrain', 5, 3);
    const [second, third] = [bare(d.b.add('s', 5, 2)), bare(d.b.add('t', -6, 0))];
    d.cast();
    d.b.run(2.2);
    expect([lost(d.v), lost(second), lost(third)]).toEqual([expect.closeTo(d.hit * 1.4), expect.closeTo(d.hit * 1.4), 0]);
  });

  it('Withering Curse halves healing', () => {
    const d = holder('witheringCurse', 5, 3);
    d.b.give(d.v, { found: ['mend'] });
    d.v.health = 20;
    d.v.maxHealth = 200;
    d.cast();
    d.b.run(0.4);
    const before = d.v.health;
    d.b.cast(d.v, 1, d.v);
    d.b.run(4.2);
    expect(d.v.health - before).toBeCloseTo(30, 0);
  });

  it('Ground Slam slams again for 50%', () => {
    const d = holder('groundSlam', 2, 3);
    d.cast(d.p);
    hold(d, 1.2);
    expect(lost(d.v)).toBeCloseTo(d.hit * 1.5);
  });

  it('Grappling Hook and Rolling Boulder stun for 0.8 seconds', () => {
    for (const id of ['grapplingHook', 'rollingBoulder'] as const) {
      for (const times of [2, 3]) {
        const d = holder(id, 4, times);
        d.cast();
        d.b.run(0.7);
        expect(lost(d.v)).toBeGreaterThan(0);
        expect(d.v.stunUntil > d.b.arena.time, `${id} ${times}`).toBe(times === 3);
      }
    }
  });

  it('Call Hound calls two', () => {
    const d = holder('callHound', 4, 3);
    d.cast();
    expect(d.b.view(d.p).monsters.filter((m) => m.ally)).toHaveLength(2);
  });

  it('Bear Trap: two at once', () => {
    const d = holder('bearTrap', 30, 3);
    for (const x of [0, 5, 10]) {
      d.p.x = x;
      d.cast();
      d.b.run(12.5);
    }
    expect(d.b.arena.traps.map((t) => t.x)).toEqual([5, 10]);
  });

  it('Whirling Blades cut for 70% a second', () => {
    const d = holder('whirlingBlades', 2, 3);
    d.cast();
    hold(d, 6);
    expect(lost(d.v)).toBeCloseTo(d.hit * 0.7 * 5);
  });

  it('Blink jumps once more within 3 seconds, on one cooldown', () => {
    const d = holder('blink', 30, 3);
    d.cast();
    expect(d.p.x).toBeCloseTo(8);
    d.b.run(1);
    d.cast();
    expect(d.p.x).toBeCloseTo(16);
    expect(d.wait()).toBeCloseTo(8 * 0.85 - 1);
    d.b.run(1);
    d.cast();
    expect(d.p.x).toBeCloseTo(16);
    const once = holder('blink', 30, 3);
    once.cast();
    once.b.run(3.1);
    expect(once.wait()).toBeCloseTo(8 * 0.85 - 3.1, 1);
  });

  it('Stone Shield bursts when it breaks and when it runs out, once', () => {
    for (const breaks of [true, false]) {
      const d = holder('stoneShield', 2, 3);
      d.cast();
      if (breaks) hurt(d.b.arena, d.p, 200, { type: 'physical', by: d.v });
      d.b.run(0.2);
      expect(lost(d.v) > 0).toBe(breaks);
      d.b.run(4.5);
      expect(lost(d.v)).toBeCloseTo(d.hit);
    }
  });

  it('Mend goes on when hit', () => {
    const d = holder('mend', 5, 3);
    d.p.health = 50;
    d.cast();
    d.b.run(1);
    hurt(d.b.arena, d.p, 10, { type: 'physical', by: d.v });
    d.b.run(4);
    expect(d.p.health).toBeCloseTo(40 + 66 * 1.6, 0);
  });

  it('smoke slows enemies in it by 40%, not its owner', () => {
    const d = holder('smokeScreen', 1, 3);
    d.cast();
    d.b.run(0.2);
    expect([speedOf(d.v, d.b.arena.time), speedOf(d.p, d.b.arena.time)]).toEqual([expect.closeTo(4.4 * 0.6), expect.closeTo(4.4)]);
    d.v.x = 6;
    d.b.run(0.3);
    expect(speedOf(d.v, d.b.arena.time)).toBeCloseTo(4.4);
  });

  it('War Cry runs 20% faster', () => {
    const d = holder('warCry', 5, 3);
    d.cast();
    expect(speedOf(d.p, d.b.arena.time)).toBeCloseTo(4.4 * 1.2);
  });

  it('Skyfall breaks the ground again for 100%', () => {
    const d = holder('skyfall', 8, 2);
    d.cast();
    hold(d, 2);
    expect(lost(d.v)).toBeCloseTo(d.hit * 4.5);
  });

  it('Earthsplitter opens two more cracks for 160%, and nobody is hit twice', () => {
    const d = holder('earthsplitter', 6, 2);
    const a = Math.PI / 2 - LAST.crackAngle;
    const side = bare(d.b.add('s', Math.sin(a) * 9, Math.cos(a) * 9));
    const close = bare(d.b.add('c', 1, 0));
    close.maxHealth = close.health = 1000;
    d.cast();
    d.b.run(0.6);
    expect([lost(d.v), lost(close)]).toEqual([expect.closeTo(d.hit * 3.2), expect.closeTo(d.hit * 3.2)]);
    expect(lost(side)).toBeCloseTo(d.hit * 1.6);
  });

  it('Thunderstorm slows by 30%', () => {
    const d = holder('thunderstorm', 4, 2);
    d.cast();
    d.b.run(0.5);
    expect(speedOf(d.v, d.b.arena.time)).toBeCloseTo(4.4 * 0.7);
  });

  it('Meteor Shower sets the ground on fire', () => {
    const d = holder('meteorShower', 5, 2);
    d.cast();
    d.b.run(1);
    expect(d.b.arena.clouds).toMatchObject([{ what: 'fire', x: 5, r: 2, damage: expect.closeTo(d.hit * 0.2) }]);
  });

  it('Gravity Well stuns with its blast', () => {
    const d = holder('gravityWell', 5, 2);
    d.cast();
    d.b.run(3);
    expect(d.v.stunUntil).toBeGreaterThan(d.b.arena.time + 0.5);
  });

  it('Berserk lasts 2 seconds longer for every kill', () => {
    for (const times of [1, 2]) {
      const d = holder('berserk', 9, times);
      d.cast();
      const until = d.p.berserkUntil;
      hurt(d.b.arena, d.b.monster('zombie', 2, 0), 999, { type: 'physical', by: d.p });
      hurt(d.b.arena, d.b.monster('zombie', 2, 0), 999, { type: 'physical', by: d.p });
      expect(d.p.berserkUntil - until).toBeCloseTo(times === 2 ? 4 : 0);
    }
  });
});

describe('what monsters drop', () => {
  /** Share of the skills or ultimates dropped for this player that are one of `ids`. */
  const share = (kind: 'skill' | 'ultimate', found: FoundSkillId[], ultimate: UltimateId | undefined, upgrades: number, ids: SkillId[]) => {
    const b = new Bench();
    let n = 7;
    // Better dice than those of the bench: here it is the shares that count.
    Object.assign(b.arena, { random: () => ((n = Math.imul(n ^ (n >>> 15), 0x2c1b3c6d) + 0x6d2b79f5) >>> 0) / 2 ** 32 });
    const p = b.add('p', 0, 0);
    b.give(p, { level: 6, found, ultimate, upgrades });
    const m = b.monster(kind === 'skill' ? 'elite' : 'boss', 3, 0);
    for (let i = 0; i < 6000; i++) dropFrom(b.arena, m, p);
    const all = [...b.arena.loot.values()].flatMap((l) => (l.ref.kind === kind && 'id' in l.ref ? [l.ref.id as SkillId] : []));
    return all.filter((id) => ids.includes(id)).length / all.length;
  };

  it('is every other time a skill the killer can still upgrade', () => {
    expect(share('skill', ['mend', 'blink'], undefined, 0, ['mend', 'blink'])).toBeCloseTo(0.5 + 0.5 * (2 / 18), 1);
    expect(share('ultimate', [], 'berserk', 1, ['berserk'])).toBeCloseTo(0.5 + 0.5 / 6, 1);
  });

  it('is anything at all without such a skill', () => {
    expect(share('skill', ['mend', 'blink'], undefined, 3, ['mend', 'blink'])).toBeCloseTo(2 / 18, 1);
    expect(share('skill', [], undefined, 0, ['mend', 'blink'])).toBeCloseTo(2 / 18, 1);
    expect(share('ultimate', [], 'berserk', 2, ['berserk'])).toBeCloseTo(1 / 6, 1);
  });
});
