import { GATES, PLAIN_LOOK, RULES, STEP, distance } from '@arena/shared';
import { describe, expect, it } from 'vitest';
import { hurt } from './damage.ts';
import { Bench, STAKE, bare, lost } from './testkit.ts';

describe('money', () => {
  it('gives everything to whoever lands the last blow', () => {
    const b = new Bench();
    const [a, c, v] = [b.add('a', 0, 0), b.add('c', 0, 3), b.add('v', 1.5, 0)];
    hurt(b.arena, v, 100, { type: 'physical', by: c });
    v.health = 5;
    b.attack(a, v, 0.4);
    expect(b.money).toEqual(['kill a v']);
    expect(a.money).toBe(STAKE * 2n);
    expect(c.money).toBe(STAKE);
    expect(b.left).toEqual([{ code: 'v', how: 'killed', held: STAKE }]);
    expect([...b.arena.loot.values()].filter((l) => l.ref.kind === 'money')).toHaveLength(0);
  });

  it('leaves the money on the ground after a death by monster, for anyone to take', () => {
    const b = new Bench();
    const [a, v] = [b.add('a', 1, 0), b.add('v', 0, 0)];
    hurt(b.arena, v, 9999, { type: 'physical', by: null });
    expect(b.money).toEqual(['fall v']);
    const pile = [...b.arena.loot.values()].find((l) => l.ref.kind === 'money')!;
    b.run(400);
    expect(b.arena.loot.has(pile.id)).toBe(true);
    b.arena.pick(a, pile.id);
    expect(b.money).toEqual(['fall v', 'pick v a']);
    expect(a.money).toBe(STAKE * 2n);
  });

  it('drops the gear of the dead as a chest that anyone can open', () => {
    const b = new Bench();
    const [a, v] = [b.add('a', 1, 0), b.add('v', 0, 0)];
    b.give(v, { items: ['forgedSteel', 'thornMail'] });
    hurt(b.arena, v, 9999, { type: 'physical', by: a });
    const chest = [...b.arena.loot.values()].find((l) => l.ref.kind === 'chest')!;
    b.arena.pick(a, chest.id);
    const inside = [...b.arena.loot.values()].map((l) => (l.ref.kind === 'item' ? l.ref.id : l.ref.kind));
    expect(inside.sort()).toEqual(['forgedSteel', 'thornMail']);
  });

  it('keeps the sum of all money right through a wild match', () => {
    const b = new Bench({ field: false, monsters: true, seed: 5 });
    const players = Array.from({ length: 10 }, (_, i) => b.add(`p${i}`, 0, 0, (['warrior', 'archer', 'mage', 'assassin'] as const)[i % 4]));
    const random = b.arena.random;
    let out = 0n;
    for (let round = 0; round < 40; round++) {
      for (const p of players.filter((q) => !q.dead)) {
        const t = players.find((q) => q !== p && !q.dead);
        if (!t) break;
        if (random() < 0.2) hurt(b.arena, p, 80, { type: 'physical', by: random() < 0.4 ? null : t });
        for (const l of b.arena.loot.values()) if (random() < 0.5) (p.x = l.x), (p.z = l.z), b.arena.pick(p, l.id);
      }
      b.run(0.5);
      out = b.left.filter((l) => l.how === 'extracted').reduce((s, l) => s + l.held, 0n);
      const held = players.reduce((s, p) => s + p.money, 0n);
      const ground = [...b.arena.loot.values()].reduce((s, l) => s + l.amount, 0n);
      expect(held + ground + out).toBe(STAKE * 10n);
    }
    expect(b.left.length).toBeGreaterThan(3);
  });
});

describe('immortality', () => {
  it('lasts three minutes and protects from damage, pushes, slows and stuns', () => {
    const b = new Bench();
    const [a, v] = [b.add('a', 5, 0), bare(b.add('v', 0, 0, 'mage', true))];
    b.run(1);
    hurt(b.arena, v, 50, { type: 'physical', by: a, push: 3, stun: 2, slow: 2 });
    expect([lost(v), v.vx, v.stunUntil, v.slowUntil]).toEqual([0, 0, 0, 0]);
    b.run(RULES.immortalSeconds);
    hurt(b.arena, v, 50, { type: 'physical', by: a });
    expect(lost(v)).toBe(50);
  });

  it('ends at once when its owner attacks a player, not when it fights monsters', () => {
    const b = new Bench();
    const [a, v] = [b.add('a', 0, 0, 'warrior', true), b.add('v', 20, 0, 'mage', true)];
    const zombie = b.monster('zombie', 1.5, 0);
    b.attack(a, zombie, 0.4);
    expect(lost(zombie)).toBeGreaterThan(0);
    expect(a.immortalUntil).toBeGreaterThan(0);
    v.x = 1.6;
    b.attack(a, v, 0.6);
    expect(a.immortalUntil).toBe(0);
    expect(lost(v)).toBe(0);
    expect(b.view(a).notices).toContainEqual({ n: 'immortalLost' });
  });

  it('gives 50% more experience for the first five minutes', () => {
    const b = new Bench();
    const [a, c] = [b.add('a', 0, 0), b.add('c', 5, 0)];
    c.bonusUntil = 0;
    hurt(b.arena, b.monster('zombie', 1, 0), 999, { type: 'physical', by: a });
    hurt(b.arena, b.monster('zombie', 6, 0), 999, { type: 'physical', by: c });
    expect([a.xp, c.xp]).toEqual([30, 20]);
    expect(b.arena.join('n', 'mage', 'Rowan', PLAIN_LOOK).bonusUntil - b.arena.time).toBe(300);
  });
});

describe('exits', () => {
  const atGate = (b: Bench, code: string, immortal = false) => {
    const gate = GATES[b.arena.exit.open];
    return b.add(code, gate.x, gate.z, 'warrior', immortal);
  };

  it('pays after ten seconds of standing still, and tells the room only that someone is leaving', () => {
    const b = new Bench();
    const [p, far] = [atGate(b, 'p'), b.add('far', 0, 0)];
    b.run(0.2);
    expect(b.view(far).notices).toEqual([{ n: 'leaving' }]);
    b.run(9.6);
    expect(b.money).toEqual([]);
    b.run(0.4);
    expect(b.money).toEqual(['extract p']);
    expect(b.left).toEqual([{ code: 'p', how: 'extracted', held: STAKE }]);
    expect(p.dead).toBe(true);
  });

  it('starts over when the player is hit, moves or is pushed', () => {
    const b = new Bench();
    const [p, foe] = [atGate(b, 'p'), b.add('foe', 0, 0)];
    b.run(9);
    hurt(b.arena, p, 1, { type: 'physical', by: foe });
    b.run(9.5);
    expect(b.money).toEqual([]);
    b.walk(p, 1, 0, 0.1);
    b.run(9.5);
    expect(b.money).toEqual([]);
    b.run(1);
    expect(b.money).toEqual(['extract p']);
  });

  it('counts a hit on the stone shield, and a blink, as leaving the spot', () => {
    const b = new Bench();
    const [p, foe] = [atGate(b, 'p'), b.add('foe', 0, 0)];
    b.give(p, { found: ['stoneShield', 'blink'] });
    b.run(9);
    b.cast(p, 1, p);
    hurt(b.arena, p, 5, { type: 'physical', by: foe });
    expect([lost(p), p.leaving]).toEqual([0, 0]);
    b.run(5);
    b.cast(p, 2, { x: p.x + 1, z: p.z });
    b.run(STEP);
    b.run(6);
    expect(b.money).toEqual([]);
  });

  it('tells the room even when the player waited in the exit for the protection to end', () => {
    const b = new Bench();
    const [p, far] = [atGate(b, 'p', true), b.add('far', 0, 0)];
    p.immortalUntil = 12;
    b.run(13);
    expect(p.notices).toContainEqual({ n: 'exitImmortal' });
    expect(far.notices).toEqual([{ n: 'leaving' }]);
  });

  it('counts Skyfall as leaving the spot, even when it lands in the exit again', () => {
    const b = new Bench();
    const p = atGate(b, 'p');
    b.give(p, { ultimate: 'skyfall', level: 6 });
    b.run(5);
    b.cast(p, 3, { x: p.x + 1, z: p.z });
    b.run(1);
    expect(p.leaving).toBeLessThan(0.5);
  });

  it('refuses the immortal and the disconnected', () => {
    const b = new Bench();
    const p = atGate(b, 'p', true);
    b.run(15);
    expect(b.money).toEqual([]);
    expect(b.view(p).notices).toContainEqual({ n: 'exitImmortal' });
    p.immortalUntil = 0;
    b.arena.disconnect(p);
    b.run(15);
    expect(b.money).toEqual([]);
  });

  it('has one open exit at a time and moves it every three minutes', () => {
    const b = new Bench();
    const seen = [b.arena.exit.open];
    for (let i = 0; i < 6; i++) {
      b.run(i ? 180 : 180.1);
      seen.push(b.arena.exit.open);
      expect(seen.at(-1)).not.toBe(seen.at(-2));
    }
    expect(new Set(seen).size).toBe(3);
  });
});

describe('what players know about each other', () => {
  it('never sends money, level or chain code of others', () => {
    const b = new Bench();
    const [a, c] = [b.add('code-a', 0, 0), b.add('code-c', 3, 0)];
    b.give(c, { level: 7, items: ['windCloak'] });
    c.money = 777n;
    a.money = 900n;
    const text = JSON.stringify({ ...b.view(a), me: null, shown: null });
    expect(text).not.toMatch(/777|code-|level|money"/);
    const other = b.view(a).players[0];
    expect(other.worn).toContain('windCloak');
    expect(Object.keys(other).sort()).toEqual(['a', 'cls', 'flags', 'id', 'look', 'name', 'run', 'worn', 'wound', 'x', 'z']);
  });

  it('counts everybody in the room, but names only those in sight', () => {
    const b = new Bench();
    const [a, near, far] = [b.add('a', 0, 0), b.add('near', 3, 0), b.add('far', RULES.sight + 1, 0)];
    near.name = 'Mira';
    far.name = 'Osric';
    const view = b.view(a);
    expect([view.people, view.players.map((p) => p.name)]).toEqual([3, ['Mira']]);
    expect(JSON.stringify(view)).not.toContain('Osric');
    b.arena.remove(far, 'extracted');
    expect(b.view(a).people).toBe(2);
  });

  it('sends nothing at all about a hidden player out of sight', () => {
    const b = new Bench();
    const [a, c, rich] = [b.add('a', 0, 0), b.add('c', RULES.sight + 1, 0), b.add('r', -40, 0)];
    rich.money *= 3n;
    b.attack(c, { x: 40, z: 0 }, 1);
    const view = b.view(a);
    expect(view.players).toEqual([]);
    expect(view.events).toEqual([]);
    c.x = RULES.sight - 1;
    expect(b.view(a).players.map((p) => p.id)).toEqual([c.id]);
  });

  it('shows the richest player with place and level, but not the amount', () => {
    const b = new Bench();
    const [a, c, d] = [b.add('a', 0, 0), b.add('c', 40, 0), b.add('d', -40, 0)];
    expect(b.view(a).shown).toBeNull();
    b.run(1);
    b.arena.addMoney(c, STAKE);
    b.run(1);
    b.arena.addMoney(d, STAKE);
    expect(b.view(a).shown).toEqual({ x: 40, z: 0, level: 1, me: false });
    expect(b.view(c).shown?.me).toBe(true);
    b.arena.addMoney(d, 1n);
    expect(b.view(a).shown?.x).toBe(-40);
  });

  it('tells the size of a hit only to the two players involved', () => {
    const b = new Bench();
    const [a, v, w] = [b.add('a', 0, 0), bare(b.add('v', 1, 0)), b.add('w', 4, 0)];
    hurt(b.arena, v, 33, { type: 'physical', by: a });
    const amounts = [a, v, w].map((p) => {
      const events = b.arena.events;
      const hit = b.view(p).events.find((e) => e.e === 'hurt')!;
      b.arena.events = events;
      return hit.e === 'hurt' && [hit.amount, hit.mine];
    });
    expect(amounts).toEqual([[33, true], [33, false], [0, false]]);
  });

  it('hides whoever stands in smoke from everyone outside, but not from the map', () => {
    const b = new Bench();
    const [a, c] = [b.add('a', 0, 0), b.add('c', 8, 0)];
    b.give(c, { found: ['smokeScreen'] });
    c.money *= 2n;
    b.cast(c, 1, c);
    b.run(0.2);
    expect(b.view(a).players).toEqual([]);
    expect(b.view(a).shown).toMatchObject({ x: 8, level: 1 });
    expect(b.view(c).players).toHaveLength(1);
    b.run(4);
    expect(b.view(a).players).toHaveLength(1);
  });
});

describe('fair play', () => {
  it('ignores inputs that would move faster than real time', () => {
    const b = new Bench();
    const p = b.add('p', 0, 0);
    let q = 0;
    b.run(2, () => {
      for (let i = 0; i < 8; i++) b.arena.input(p, { q: ++q, mx: 1, mz: 0, ax: 9, az: 0, attack: false });
    });
    expect(p.x).toBeLessThan(RULES.runSpeed * 2 + RULES.runSpeed * 12 * STEP + 0.01);
  });

  it('ignores casts on cooldown, out of range, or of skills the player does not have', () => {
    const b = new Bench();
    const [p, v] = [b.add('p', 0, 0, 'mage'), b.add('v', 14, 0)];
    b.cast(p, 1, v);
    b.cast(p, 3, v);
    b.cast(p, 0, v);
    b.run(1.5);
    expect(lost(v)).toBe(0);
    v.x = 6;
    b.cast(p, 0, v);
    b.run(1);
    expect(lost(v)).toBe(0);
    b.run(3.6);
    b.cast(p, 0, v);
    b.run(1);
    expect(lost(v)).toBeGreaterThan(0);
  });

  it('keeps the pace of attacks no matter how often the button is pressed', () => {
    const b = new Bench();
    const [p, v] = [b.add('p', 0, 0), b.add('v', 1.4, 0)];
    b.give(v, { level: 10 });
    let hits = 0;
    let last = v.health;
    b.run(5, () => {
      v.x = 1.4;
      v.z = v.vx = v.vz = 0;
      b.arena.input(p, { q: 1, mx: 0, mz: 0, ax: 2, az: 0, attack: true });
      if (v.health < last) hits++;
      last = v.health;
    });
    expect(hits).toBeLessThanOrEqual(10);
    expect(hits).toBeGreaterThanOrEqual(9);
  });

  it('leaves a disconnected character standing and vulnerable, and ends it after two minutes', () => {
    const b = new Bench();
    const [p, foe] = [b.add('p', 0, 0), b.add('foe', 30, 0)];
    b.walk(p, 1, 0, 0.5);
    b.arena.disconnect(p);
    const { x } = p;
    b.run(5);
    expect(p.x).toBeCloseTo(x, 5);
    hurt(b.arena, p, 30, { type: 'physical', by: foe });
    expect(lost(p)).toBeCloseTo(30 / 1.2);
    b.run(110);
    b.arena.reconnect(p);
    expect([p.dead, p.money, lost(p)]).toEqual([false, STAKE, expect.closeTo(30 / 1.2)]);
    b.arena.disconnect(p);
    b.run(121);
    expect(b.left).toEqual([{ code: 'p', how: 'disconnected', held: STAKE }]);
    expect(b.money).toEqual(['fall p']);
  });

  it('gives the kill to the attacker even while the victim is disconnected', () => {
    const b = new Bench();
    const [p, foe] = [b.add('p', 0, 0), b.add('foe', 1.5, 0)];
    b.arena.disconnect(p);
    hurt(b.arena, p, 999, { type: 'physical', by: foe });
    expect(b.money).toEqual(['kill foe p']);
  });
});

describe('growing', () => {
  it('keeps the share of health when gear changes, so swapping charms heals nobody', () => {
    const b = new Bench();
    const p = b.add('p', 0, 0, 'mage');
    p.health = 40;
    for (const item of ['bloodCharm', null, 'bloodCharm', null] as const) {
      p.worn[2] = item;
      b.arena.refresh(p);
    }
    expect(p.health).toBeCloseTo(40);
  });

  it('goes from level 1 to 10 and grows by 5% a level', () => {
    const b = new Bench();
    const p = b.add('p', 0, 0);
    for (let i = 0; i < 200; i++) hurt(b.arena, b.monster('zombie', 1, 0), 999, { type: 'physical', by: p });
    expect(p.level).toBe(10);
    expect(p.maxHealth).toBe(Math.round(220 * 1.45));
  });

  it('never drops money from monsters', () => {
    const b = new Bench();
    const p = b.add('p', 0, 0);
    for (const kind of ['zombie', 'elite', 'bloater', 'hound', 'boss'] as const) {
      for (let i = 0; i < 40; i++) hurt(b.arena, b.monster(kind, 3, 0), 99999, { type: 'physical', by: p });
    }
    const kinds = new Set([...b.arena.loot.values()].map((l) => l.ref.kind));
    expect(kinds).toEqual(new Set(['item', 'skill', 'ultimate']));
    expect(p.money).toBe(STAKE);
  });

  it('keeps found skills for good, makes them better when found again, and the ultimate waits for level 6', () => {
    const b = new Bench();
    const p = b.add('p', 0, 0);
    const lay = (ref: { kind: 'skill'; id: 'mend' | 'blink' | 'lightning' } | { kind: 'ultimate'; id: 'berserk' | 'skyfall' }) => {
      const loot = { id: b.arena.id(), ref, x: 0, z: 0.5, expires: Infinity, inside: [], from: '', amount: 0n };
      b.arena.loot.set(loot.id, loot);
      b.arena.pick(p, loot.id);
      return b.arena.loot.has(loot.id) ? 'left' : 'taken';
    };
    const often = (ref: Parameters<typeof lay>[0]) => [1, 2, 3, 4].map(() => lay(ref)).join(' ');
    expect(often({ kind: 'skill', id: 'mend' })).toBe('taken taken taken taken');
    expect(lay({ kind: 'skill', id: 'mend' })).toBe('left');
    expect(b.view(p).notices.slice(-2)).toEqual([{ n: 'upgraded', id: 'mend', times: 3 }, { n: 'refused', why: 'mastered' }]);
    expect(lay({ kind: 'skill', id: 'blink' })).toBe('taken');
    expect(lay({ kind: 'skill', id: 'lightning' })).toBe('left');
    expect(lay({ kind: 'ultimate', id: 'berserk' })).toBe('left');
    p.level = 6;
    expect(often({ kind: 'ultimate', id: 'berserk' })).toBe('taken taken taken left');
    expect(lay({ kind: 'ultimate', id: 'skyfall' })).toBe('left');
    expect([p.found, p.ultimate, p.upgrades]).toEqual([['mend', 'blink'], 'berserk', [0, 3, 0, 2]]);
  });

  it('never picks anything up by walking over it', () => {
    const b = new Bench();
    const p = b.add('p', -3, 0);
    b.arena.loot.set(900, { id: 900, ref: { kind: 'item', id: 'windCloak' }, x: 0, z: 0, expires: Infinity, inside: [], from: '', amount: 0n });
    b.walk(p, 1, 0, 2);
    expect(p.worn).toEqual([null, null, null]);
    expect(b.arena.loot.has(900)).toBe(true);
  });

  it('starts every character from nothing', () => {
    const b = new Bench();
    const p = b.arena.join('again', 'archer', 'Rowan', PLAIN_LOOK);
    expect([p.level, p.xp, p.worn, p.found, p.ultimate, p.upgrades]).toEqual([1, 0, [null, null, null], [null, null], null, [0, 0, 0, 0]]);
  });
});

describe('monsters return', () => {
  it('after a minute, the boss after five, and never in sight of a player', () => {
    const b = new Bench({ field: false, monsters: true });
    const p = b.add('p', -46, 6);
    const boss = [...b.arena.monsters.values()].find((m) => m.type === 'boss')!;
    const home = { x: boss.x, z: boss.z };
    const alive = (type: string) => [...b.arena.monsters.values()].filter((m) => m.type === type && m.camp >= 0).length;
    const zombies = alive('zombie');
    const zombie = [...b.arena.monsters.values()].find((m) => m.type === 'zombie' && distance(m.x, m.z, 36, -6) < 6)!;
    hurt(b.arena, zombie, 999, { type: 'physical', by: p });
    hurt(b.arena, boss, 99999, { type: 'physical', by: p });
    b.run(58);
    expect(alive('zombie')).toBe(zombies - 1);
    b.run(4);
    expect(alive('zombie')).toBe(zombies);
    p.immortalUntil = Infinity;
    b.run(230, () => Object.assign(p, home));
    b.run(20, () => Object.assign(p, home));
    expect(alive('boss')).toBe(0);
    b.run(4, () => Object.assign(p, { x: -46, z: 6 }));
    expect(alive('boss')).toBe(1);
  });
});
