import { CAMPS, CLASS_IDS, GATES, MAP, RULES, SNAPSHOT_EVERY, STEP, buildingAt, distance, type ClassId, type InputMessage, type Snapshot } from '@arena/shared';
import { describe, expect, it } from 'vitest';
import { Brain } from './brain.ts';
import { dropLoot } from './loot.ts';
import { pathsOf } from './paths.ts';
import { Bench, dice, lost } from './testkit.ts';
import type { Player } from './types.ts';
import { snapshots } from './view.ts';

/** What went to the server, for comparing two runs. */
type Sent = (InputMessage | { slot: number } | number | 'drink')[];

/** Lets a bot play a character. `wire` is what happens to a snapshot on the way to it. */
function play(b: Bench, p: Player, seed = 1, wire = (s: Snapshot) => s) {
  const { arena } = b;
  const sent: Sent = [];
  const brain = new Brain(arena.map, {
    input: (m) => (sent.push(m), arena.input(p, m)),
    cast: (m) => (sent.push(m), arena.cast(p, m)),
    pick: (id) => (sent.push(id), arena.pick(p, id)),
    drink: () => (sent.push('drink'), arena.drink(p)),
  }, dice(seed));
  let steps = 0;
  const run = (seconds: number, each?: () => void) => {
    for (let i = 0; i < Math.round(seconds / STEP) && !p.dead; i++) {
      brain.step();
      each?.();
      arena.tick();
      if (++steps % SNAPSHOT_EVERY === 0) for (const [q, s] of snapshots(arena)) if (q === p) brain.see(wire(s));
    }
  };
  return { sent, run };
}
const classOf = (seed: number): ClassId => CLASS_IDS[seed % CLASS_IDS.length];
/** The whole map with its monsters, and a bot that has just come in. */
function world(seed: number) {
  const b = new Bench({ field: false, monsters: true, seed: seed * 7919 });
  const at = MAP.spawns[(seed * 5) % MAP.spawns.length];
  const p = b.add('bot', at.x, at.z, classOf(seed), true);
  return { b, p, at, ...play(b, p, seed) };
}

describe('ways over the map', () => {
  it('lead from every spawn to every house and camp, through no wall and nothing solid', () => {
    const paths = pathsOf(MAP);
    for (const from of [MAP.spawns[0], MAP.spawns[9]]) {
      for (const to of [...MAP.spawns, ...MAP.buildings, ...CAMPS, ...GATES]) {
        const way = paths.find(from, to);
        if (from === to) continue;
        expect(way.length, `to ${to.x} ${to.z}`).toBeGreaterThan(1);
        expect(distance(way.at(-1)!.x, way.at(-1)!.z, to.x, to.z)).toBeLessThan(1.5);
        for (let i = 1; i < way.length; i++) expect(paths.clear(way[i - 1], way[i])).toBe(true);
      }
    }
  });

  it('go around what is to be avoided when there is another way', () => {
    const paths = pathsOf(MAP);
    const [from, to, boss] = [{ x: 46, z: -45 }, { x: 14, z: -40 }, { x: 31, z: -30, r: 10 }];
    const near = (way: { x: number; z: number }[]) => Math.min(...way.map((p) => distance(p.x, p.z, boss.x, boss.z)));
    expect(near(paths.find(from, to, [boss]))).toBeGreaterThan(boss.r - 0.8);
  });
});

describe('a bot in a whole match', () => {
  it('gets stronger, never gets stuck and never leaves through an exit', () => {
    for (let seed = 1; seed <= 8; seed++) {
      const { b, p, run } = world(seed);
      let [mark, idle] = [{ x: p.x, z: p.z, at: 0 }, 0];
      run(300, () => {
        const busy = p.health < p.maxHealth || b.arena.units().some((u) => u !== p && distance(u.x, u.z, p.x, p.z) < 10);
        if (busy || distance(p.x, p.z, mark.x, mark.z) > 3) mark = { x: p.x, z: p.z, at: b.arena.time };
        idle = Math.max(idle, b.arena.time - mark.at);
        expect(p.leaving).toBeLessThan(2);
        if (b.arena.time < 180) expect(p.dead).toBe(false);
      });
      expect(p.level, `level with seed ${seed}`).toBeGreaterThanOrEqual(3);
      expect(idle, `seconds without moving with seed ${seed}`).toBeLessThan(12);
      expect(b.money.filter((m) => m.startsWith('extract'))).toEqual([]);
    }
  }, 60_000);

  it('comes for a player who just stands somewhere, once its immortality is over', () => {
    let found = 0;
    for (let seed = 1; seed <= 6; seed++) {
      const { b, p, at, run } = world(seed);
      const far = MAP.spawns.reduce((q, s) => (distance(s.x, s.z, at.x, at.z) > distance(q.x, q.z, at.x, at.z) ? s : q));
      const man = b.add('man', far.x, far.z, 'mage');
      let hitAt = 0;
      run(600, () => {
        // No monster takes part in this.
        for (const m of b.arena.monsters.values()) if (distance(m.x, m.z, man.x, man.z) < 14) b.arena.monsters.delete(m.id);
        if (!hitAt && lost(man) > 0) hitAt = b.arena.time;
        if (man.dead) p.dead = true;
      });
      if (!hitAt) continue;
      found++;
      expect(hitAt).toBeGreaterThan(RULES.immortalSeconds);
    }
    expect(found).toBeGreaterThanOrEqual(5);
  }, 60_000);

  it('knows nothing but its snapshots', () => {
    const sent = [(s: Snapshot) => s, (s: Snapshot) => JSON.parse(JSON.stringify(s)) as Snapshot].map((wire) => {
      const b = new Bench({ field: false, monsters: true, seed: 5 });
      const p = b.add('bot', MAP.spawns[3].x, MAP.spawns[3].z, 'archer', true);
      const other = b.add('man', MAP.spawns[4].x, MAP.spawns[4].z, 'mage', true);
      const [one, two] = [play(b, p, 5, wire), play(b, other, 6)];
      one.run(120);
      two.run(0);
      return one.sent;
    });
    expect(sent[0].length).toBeGreaterThan(3000);
    expect(sent[1]).toEqual(sent[0]);
  });
});

describe('a bot and other players', () => {
  const field = (cls: ClassId = 'warrior', immortal = false) => {
    const b = new Bench();
    const p = b.add('bot', -30, 0, cls, immortal);
    return { b, p, ...play(b, p, 3) };
  };

  it('fights whom it sees, with every class', () => {
    for (const cls of CLASS_IDS) {
      const { b, run } = field(cls);
      const man = b.add('man', -20, 0);
      run(40, () => (man.inputs = []));
      expect(man.dead, cls).toBe(true);
    }
  });

  it('does not notice whoever hides', () => {
    const [hidden, nobody] = [true, false].map((there) => {
      const { b, sent, run } = field();
      if (there) b.add('man', -26, 0).vanishUntil = Infinity;
      run(20);
      return sent;
    });
    expect(hidden).toEqual(nobody);
  });

  it('keeps its own immortality, and leaves the immortal alone', () => {
    const { b, p, run } = field('archer', true);
    // Hitting the immortal would end its own immortality too, also when it aims at a zombie next to them.
    const man = b.add('man', -27, 0, 'mage', true);
    b.monster('zombie', -24, 1);
    run(60);
    expect(p.immortalUntil).toBe(RULES.immortalSeconds);
    b.arena.monsters.clear();
    run(2);
    p.immortalUntil = man.shownUntil = 0;
    run(20);
    expect(man.shownUntil).toBe(0);
  });

  it('does not strike at once, and misses many who keep moving', () => {
    const { b, p, run } = field('archer');
    p.ready[0] = Infinity;
    const man = b.add('man', -22, 0);
    man.maxHealth = man.health = 1e6;
    run(0.3);
    expect(p.attackAt).toBe(0);
    let [shots, last] = [0, 0];
    run(60, () => {
      Object.assign(man, { x: p.x + 8, z: p.z + Math.sin(b.arena.time * 1.4) * 3 });
      if (p.attackAt !== last) shots++;
      last = p.attackAt;
    });
    const hits = lost(man) / 14;
    expect(shots).toBeGreaterThan(40);
    expect(hits / shots).toBeGreaterThan(0.1);
    expect(hits / shots).toBeLessThan(0.7);
  });
});

describe('a bot looks after itself', () => {
  it('goes into a house for a chest, puts on what is in it, and comes out again', () => {
    const b = new Bench({ field: false });
    b.arena.loot.clear();
    const [house] = MAP.buildings;
    const p = b.add('bot', house.x, house.z, 'warrior');
    dropLoot(b.arena, { kind: 'crate' }, house, { inside: [{ kind: 'item', id: 'ak' }, { kind: 'potion' }], expires: Infinity });
    const { run } = play(b, p, 2);
    run(20);
    expect([p.worn[0], p.potions]).toEqual(['ak', 1]);
    run(20);
    expect(buildingAt(MAP, p)).not.toBe(house);
  });

  it('drinks when it is hurt and nobody is near', () => {
    for (const near of [false, true]) {
      const b = new Bench();
      const p = b.add('bot', -30, 0);
      Object.assign(p, { potions: 1, health: p.maxHealth * 0.4 });
      if (near) b.monster('zombie', -27, 0).stunUntil = Infinity;
      const { run } = play(b, p, 2);
      run(near ? 1.5 : 6);
      expect(p.potions).toBe(near ? 1 : 0);
      if (!near) expect(p.health).toBeGreaterThan(p.maxHealth * 0.7);
    }
  });

  it('stays away from the boss, and leaves the open exit before it counts as leaving', () => {
    const b = new Bench({ field: false, monsters: true });
    const p = b.add('bot', 31, -18, 'mage');
    const { run } = play(b, p, 4);
    run(30, () => (p.health = p.maxHealth));
    const boss = [...b.arena.monsters.values()].find((m) => m.type === 'boss')!;
    expect(lost(boss)).toBe(0);
    const gate = GATES[b.arena.exit.open];
    Object.assign(p, { x: gate.x, z: gate.z });
    b.arena.monsters.clear();
    run(15, () => expect(p.leaving).toBeLessThan(1));
    expect(p.dead).toBe(false);
  });
});
