import {
  EFFECTS, PASSIVES, RULES, SKILLS, STEP, angleBetween, clamp, distance, jumpTo, pushFor, settle, solidAt, type CastMessage,
  type SkillId,
} from '@arena/shared';
import type { Arena } from './arena.ts';
import { hurt, hurtArea } from './damage.ts';
import { summon } from './monsters.ts';
import { shoot } from './shots.ts';
import { attackOf, cooldownFactor, heavy } from './stats.ts';
import type { Player, Unit } from './types.ts';

/** Lets a cloud's last hit land when it falls exactly on its end. */
export const LAST_TICK = STEP + 0.001;

interface Aim {
  /** Direction, and the aimed spot clamped to the skill's range. */
  a: number;
  x: number;
  z: number;
}

/** Uses the skill in a slot. Anything not allowed is ignored: the browser cannot talk its way past a cooldown. */
export function cast(arena: Arena, p: Player, m: CastMessage) {
  const id = arena.skillsOf(p)[m.slot];
  const { time } = arena;
  if (!id || time < p.ready[m.slot] || time < p.lockUntil || time < p.stunUntil) return;
  const def = SKILLS[id];
  const a = Math.atan2(m.ax - p.x, m.az - p.z);
  const reach = Math.min(def.range, distance(p.x, p.z, m.ax, m.az));
  const aim: Aim = { a, x: p.x + Math.sin(a) * reach, z: p.z + Math.cos(a) * reach };
  p.ready[m.slot] = time + def.cooldown * cooldownFactor(p);
  if (p.cls === 'mage') {
    for (let i = 0; i < 4; i++) if (i !== m.slot) p.ready[i] = Math.max(time, p.ready[i] - PASSIVES.arcaneFlowSeconds);
  }
  p.a = a;
  if (def.cast) {
    p.busyUntil = time + def.cast;
    p.lockUntil = time + def.cast;
  }
  arena.emit({ e: 'cast', id: p.id, skill: id, x: aim.x, z: aim.z, a }, p, p);
  EFFECT[id](arena, p, aim);
}

/** Runs something unless the caster died or was stunned in the meantime. */
const whileAble = (arena: Arena, p: Player, seconds: number, run: () => void) =>
  arena.after(seconds, () => {
    if (!p.dead && arena.time >= p.stunUntil) run();
  });

const power = (arena: Arena, p: Player, id: SkillId) => attackOf(p, arena.time) * SKILLS[id].damage;

const EFFECT: Record<SkillId, (arena: Arena, p: Player, aim: Aim) => void> = {
  dashSlash(arena, p, aim) {
    const v = pushFor(SKILLS.dashSlash.range, STEP);
    p.vx = Math.sin(aim.a) * v;
    p.vz = Math.cos(aim.a) * v;
    p.dash = { until: arena.time + 0.35, hit: new Set() };
  },

  piercingArrow(arena, p, aim) {
    whileAble(arena, p, 0.16, () => shoot(arena, p, 'pierce', aim.a, SKILLS.piercingArrow.range));
  },

  fireball(arena, p, aim) {
    whileAble(arena, p, 0.17, () => shoot(arena, p, 'fireball', aim.a, SKILLS.fireball.range));
  },

  fireBomb(arena, p, aim) {
    const { radius } = SKILLS.fireBomb;
    whileAble(arena, p, 0.24, () =>
      arena.after(0.55, () => {
        arena.emit({ e: 'blast', what: 'bomb', x: aim.x, z: aim.z, r: radius }, aim);
        hurtArea(arena, aim.x, aim.z, radius, { by: p, damage: power(arena, p, 'fireBomb'), push: 1 });
      }),
    );
  },

  lightning(arena, p, aim) {
    const strikes = 3;
    for (let i = 0; i < strikes; i++) {
      arena.after(0.25 + (i * SKILLS.lightning.lasts) / strikes, () => {
        arena.emit({ e: 'bolt', x: aim.x, z: aim.z, from: p.id }, aim);
        hurtArea(arena, aim.x, aim.z, SKILLS.lightning.radius, { by: p, damage: power(arena, p, 'lightning') / strikes });
      });
    }
  },

  frostBeam(arena, p) {
    const { lasts, range, radius } = SKILLS.frostBeam;
    const ticks = 6;
    for (let i = 0; i < ticks; i++) {
      whileAble(arena, p, 0.14 + (i * (lasts - 0.2)) / ticks, () => {
        p.a = Math.atan2(p.aim.x - p.x, p.aim.z - p.z);
        for (const u of arena.enemies(p)) {
          const d = distance(u.x, u.z, p.x, p.z);
          const off = angleBetween(Math.atan2(u.x - p.x, u.z - p.z), p.a);
          if (d > range + u.r || Math.abs(off) > Math.PI / 2 || Math.abs(Math.sin(off) * d) > radius + u.r) continue;
          if (behindHouse(arena, p, u)) continue;
          hurt(arena, u, power(arena, p, 'frostBeam') / ticks, { by: p, from: p, a: p.a, slow: EFFECTS.slowSeconds });
        }
      });
    }
  },

  poisonRing(arena, p) {
    const { radius, lasts } = SKILLS.poisonRing;
    const at = { x: p.x, z: p.z };
    const once = new Set<number>();
    arena.after(0.3, () => {
      arena.emit({ e: 'blast', what: 'ring', x: at.x, z: at.z, r: radius }, at);
      for (let i = 1; i <= 10; i++) {
        arena.after(i * 0.1, () =>
          hurtArea(arena, at.x, at.z, (radius * i) / 10, { by: p, damage: power(arena, p, 'poisonRing'), push: 0.5, once }),
        );
      }
      const perSecond = power(arena, p, 'poisonRing') / lasts;
      arena.clouds.push({
        what: 'poison', by: p, ...at, r: EFFECTS.cloudRadius, until: arena.time + lasts + LAST_TICK, next: arena.time + 0.5, damage: perSecond,
      });
      arena.emit({ e: 'cloud', what: 'poison', ...at, r: EFFECTS.cloudRadius, lasts }, at);
    });
  },

  groundSlam(arena, p) {
    const { radius, lasts } = SKILLS.groundSlam;
    whileAble(arena, p, 0.3, () => {
      arena.emit({ e: 'blast', what: 'slam', x: p.x, z: p.z, r: radius }, p);
      hurtArea(arena, p.x, p.z, radius, { by: p, from: p, damage: power(arena, p, 'groundSlam'), push: 2, stun: lasts });
    });
  },

  blink(arena, p, aim) {
    const to = jumpTo(arena.map, p, aim.a, SKILLS.blink.range, p.r);
    p.x = to.x;
    p.z = to.z;
    p.vx = p.vz = 0;
  },

  stoneShield(arena, p) {
    p.shield = p.maxHealth * EFFECTS.shieldShare;
    p.shieldUntil = arena.time + SKILLS.stoneShield.lasts;
  },

  mend(arena, p) {
    p.mendUntil = arena.time + SKILLS.mend.lasts;
  },

  smokeScreen(arena, p) {
    const { radius, lasts } = SKILLS.smokeScreen;
    arena.clouds.push({ what: 'smoke', by: p, x: p.x, z: p.z, r: radius, until: arena.time + lasts, next: Infinity, damage: 0 });
    arena.emit({ e: 'cloud', what: 'smoke', x: p.x, z: p.z, r: radius, lasts }, p);
  },

  grapplingHook(arena, p, aim) {
    whileAble(arena, p, 0.15, () => {
      let caught: Unit | null = null;
      let d = 0;
      while (!caught && d < SKILLS.grapplingHook.range) {
        d += 0.25;
        const x = p.x + Math.sin(aim.a) * d;
        const z = p.z + Math.cos(aim.a) * d;
        if (solidAt(arena.map, x, z)) break;
        caught = arena.enemiesWithin(p, x, z, 0.25)[0] ?? null;
      }
      arena.emit({ e: 'hook', id: p.id, x: p.x + Math.sin(aim.a) * d, z: p.z + Math.cos(aim.a) * d }, p, p);
      if (!caught) return;
      const back = Math.atan2(p.x - caught.x, p.z - caught.z);
      const metres = heavy(caught) ? 0 : Math.max(0, distance(p.x, p.z, caught.x, caught.z) - p.r - caught.r - 0.3);
      hurt(arena, caught, power(arena, p, 'grapplingHook'), { by: p, from: p, a: back, push: metres });
    });
  },

  callHound(arena, p) {
    const { damage, lasts } = SKILLS.callHound;
    summon(arena, p, 'hound', damage, lasts, p.a);
  },

  walkingBomb(arena, p, aim) {
    const { damage, lasts } = SKILLS.walkingBomb;
    summon(arena, p, 'bloater', damage, lasts, aim.a);
  },

  skyfall(arena, p, aim) {
    const { radius, lasts, cast: air } = SKILLS.skyfall;
    const to = settle(arena.map, aim, p.r);
    arena.emit({ e: 'warn', x: to.x, z: to.z, r: radius, lasts: air }, to, p);
    arena.after(air, () => {
      if (p.dead) return;
      p.x = to.x;
      p.z = to.z;
      p.vx = p.vz = 0;
      arena.emit({ e: 'blast', what: 'skyfall', x: to.x, z: to.z, r: radius }, to);
      hurtArea(arena, to.x, to.z, radius, { by: p, from: p, damage: power(arena, p, 'skyfall'), push: 1.2, stun: lasts });
    });
  },

  thunderstorm(arena, p) {
    const { radius, lasts } = SKILLS.thunderstorm;
    for (let i = 0; i < lasts; i++) {
      arena.after(0.4 + i, () => {
        if (p.dead) return;
        for (const u of arena.enemiesWithin(p, p.x, p.z, radius)) {
          arena.emit({ e: 'bolt', x: u.x, z: u.z }, u, u.kind === 'player' ? u : null);
          hurt(arena, u, power(arena, p, 'thunderstorm'), { by: p, a: Math.atan2(u.x - p.x, u.z - p.z) });
        }
      });
    }
  },

  berserk(arena, p) {
    p.berserkUntil = arena.time + SKILLS.berserk.lasts;
    p.stunUntil = p.slowUntil = 0;
  },
};

const behindHouse = (arena: Arena, p: Unit, u: Unit) => {
  const d = distance(p.x, p.z, u.x, u.z);
  for (let i = 0.5; i < d; i += 0.5) {
    if (solidAt(arena.map, p.x + ((u.x - p.x) * i) / d, p.z + ((u.z - p.z) * i) / d)?.house) return true;
  }
  return false;
};

/** Cuts whatever the dash passes, once each. */
export function runDash(arena: Arena, p: Player) {
  if (!p.dash) return;
  for (const u of arena.enemiesWithin(p, p.x, p.z, SKILLS.dashSlash.radius)) {
    if (p.dash.hit.has(u.id)) continue;
    p.dash.hit.add(u.id);
    hurt(arena, u, power(arena, p, 'dashSlash'), { by: p, from: p, a: p.a, push: 0.3 });
  }
  if (arena.time >= p.dash.until) p.dash = null;
}

/** Seconds left of a cooldown, for the interface. */
export const secondsLeft = (arena: Arena, p: Player, slot: number) => clamp(p.ready[slot] - arena.time, 0, RULES.bossRespawnSeconds);
