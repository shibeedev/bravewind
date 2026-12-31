import { MAP, PLAIN_LOOK, STEP, type ClassId, type FoundSkillId, type GameMap, type ItemId, type MonsterId, type UltimateId } from '@arena/shared';
import { Arena } from './arena.ts';
import { snapshots } from './view.ts';
import type { Leave, Monster, Player } from './types.ts';

export const STAKE = 100_000_000n;
/** A flat field without houses or trees. */
const FIELD: GameMap = { ...MAP, props: [], solids: [], buildings: [], thickets: [], near: () => [] };

/** A repeatable random source, so a failing test fails every time. */
export function dice(seed = 1) {
  let n = seed;
  return () => {
    n = (n * 1103515245 + 12345) % 2147483648;
    return n / 2147483648;
  };
}

/** An arena under control: money calls and exits are recorded, monsters only appear when asked for. */
export class Bench {
  readonly money: string[] = [];
  readonly left: { code: string; how: Leave; held: bigint }[] = [];
  readonly arena: Arena;
  private q = 0;

  constructor(options: { field?: boolean; monsters?: boolean; seed?: number } = {}) {
    this.arena = new Arena({
      stake: STAKE,
      map: options.field === false ? undefined : FIELD,
      random: dice(options.seed),
      onLeave: (p, how, held) => this.left.push({ code: p.code, how, held }),
      ledger: {
        kill: (killer, victim) => this.money.push(`kill ${killer} ${victim}`),
        fall: (victim) => this.money.push(`fall ${victim}`),
        pick: (from, to) => this.money.push(`pick ${from} ${to}`),
        extract: (who) => this.money.push(`extract ${who}`),
      },
    });
    if (!options.monsters) this.arena.monsters.clear();
  }

  /** A player at a spot, no longer immortal unless asked. */
  add(code: string, x: number, z: number, cls: ClassId = 'warrior', immortal = false): Player {
    const p = this.arena.join(code, cls, 'Rowan', PLAIN_LOOK);
    Object.assign(p, { x, z, a: Math.PI / 2 });
    if (!immortal) p.immortalUntil = 0;
    return p;
  }

  give(p: Player, what: { found?: FoundSkillId[]; ultimate?: UltimateId; items?: ItemId[]; level?: number; upgrades?: number }) {
    if (what.level) p.level = what.level;
    if (what.found) p.found = [what.found[0] ?? null, what.found[1] ?? null];
    if (what.ultimate) p.ultimate = what.ultimate;
    if (what.upgrades) p.upgrades = [0, what.upgrades, what.upgrades, what.upgrades];
    for (const item of what.items ?? []) p.worn[p.worn.indexOf(null)] = item;
    this.arena.refresh(p);
    p.health = p.maxHealth;
  }

  monster(type: MonsterId, x: number, z: number): Monster {
    this.arena.respawns.push({ camp: 0, type, at: 0 });
    const players = [...this.arena.players.values()].map((p) => [p, p.x] as const);
    for (const [p] of players) p.x += 1000;
    const before = new Set(this.arena.monsters.keys());
    this.arena.tick(0);
    for (const [p, at] of players) p.x = at;
    const m = [...this.arena.monsters.values()].find((n) => !before.has(n.id))!;
    return Object.assign(m, { x, z, homeX: x, homeZ: z, rest: 0, camp: -1 });
  }

  run(seconds: number, each?: () => void) {
    for (let i = 0; i < Math.round(seconds / STEP); i++) {
      each?.();
      this.arena.tick();
    }
  }

  /** Holds the attack button, aiming at a spot, for some seconds. */
  attack(p: Player, at: { x: number; z: number }, seconds: number) {
    this.run(seconds, () => this.arena.input(p, { q: ++this.q, mx: 0, mz: 0, ax: at.x, az: at.z, attack: true }));
  }

  walk(p: Player, mx: number, mz: number, seconds: number) {
    this.run(seconds, () => this.arena.input(p, { q: ++this.q, mx, mz, ax: p.x + mx, az: p.z + mz, attack: false }));
  }

  cast(p: Player, slot: 0 | 1 | 2 | 3, at: { x: number; z: number }) {
    this.arena.cast(p, { slot, ax: at.x, az: at.z });
  }

  view(p: Player) {
    return snapshots(this.arena).find(([q]) => q === p)![1];
  }
}

/** Without armor and resistance, so every hit shows its full damage. */
export const bare = <T extends { cursedUntil: number }>(u: T): T => Object.assign(u, { cursedUntil: Infinity });

export const lost = (u: { maxHealth: number; health: number }) => u.maxHealth - u.health;
