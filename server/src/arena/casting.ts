import {
  EFFECTS, LAST, PASSIVES, RULES, SKILLS, STEP, angleBetween, clamp, distance, jumpTo, pushFor, settle, shelteredAim, solidAt, upgradesOf, walled,
  type CastMessage, type SkillId,
} from '@arena/shared';
import type { Arena } from './arena.ts';
import { smoke, spread } from './clouds.ts';
import { heal, hurt, hurtArea, shove } from './damage.ts';
import { summon } from './monsters.ts';
import { shoot } from './shots.ts';
import { cooldownFactor, immortal, massive, powerOf } from './stats.ts';
import type { Player, Unit } from './types.ts';

interface Aim {
  /** Direction, and the aimed spot clamped to the skill's range. */
  a: number;
  x: number;
  z: number;
  /** How much the upgrades add: 1 is the skill as it was found. */
  gain: number;
  /** Whether it has its last upgrade. */
  last: boolean;
}

/** The full cooldown of a skill in the hands of this player. */
export const cooldownOf = (p: Player, id: SkillId, upgrades: number) =>
  SKILLS[id].cooldown * (1 - upgradesOf(id).sooner * upgrades) * cooldownFactor(p);

/** Uses the skill in a slot. Anything not allowed is ignored: the browser cannot talk its way past a cooldown. */
export function cast(arena: Arena, p: Player, m: CastMessage) {
  const id = arena.skillsOf(p)[m.slot];
  const { time } = arena;
  if (!id || time < p.ready[m.slot] || time < p.lockUntil || time < p.stunUntil) return;
  const def = SKILLS[id];
  const upgrades = p.upgrades[m.slot];
  const { gain: each, most } = upgradesOf(id);
  const gain = 1 + each * upgrades;
  const a = Math.atan2(m.ax - p.x, m.az - p.z);
  const reach = Math.min(def.range, distance(p.x, p.z, m.ax, m.az));
  const spot = shelteredAim(arena.map, p, { x: p.x + Math.sin(a) * reach, z: p.z + Math.cos(a) * reach });
  const aim: Aim = { a, ...spot, gain, last: upgrades >= most };
  if (id === 'lifeDrain' && !prey(arena, p, aim).length) return void p.notices.push({ n: 'refused', why: 'noTarget' });
  p.ready[m.slot] = time + cooldownOf(p, id, upgrades);
  if (id === 'blink' && aim.last) secondJump(p, m.slot, time);
  if (p.cls === 'mage') {
    for (let i = 0; i < 4; i++) if (i !== m.slot) p.ready[i] = Math.max(time, p.ready[i] - PASSIVES.arcaneFlowSeconds);
  }
  p.a = a;
  if (def.cast) {
    p.busyUntil = time + def.cast;
    p.lockUntil = time + def.cast;
  }
  arena.reveal(p);
  arena.emit({ e: 'cast', id: p.id, skill: id, x: aim.x, z: aim.z, a }, p, p);
  EFFECT[id](arena, p, aim);
}

/** The first jump leaves the skill ready for another one, the second takes the cooldown the first one started. */
function secondJump(p: Player, slot: CastMessage['slot'], time: number) {
  if (p.again) {
    p.ready[slot] = p.again.ready;
    p.again = null;
    return;
  }
  p.again = { slot, until: time + LAST.blinkSeconds, ready: p.ready[slot] };
  p.ready[slot] = time + 0.2;
}

/** Runs something unless the caster died or was stunned in the meantime. */
const whileAble = (arena: Arena, p: Player, seconds: number, run: () => void) =>
  arena.after(seconds, () => {
    if (!p.dead && arena.time >= p.stunUntil) run();
  });

/** Damage of a skill right now. `share` stands in for the one in its table. */
const power = (arena: Arena, p: Player, id: SkillId, aim: Aim, share: number = SKILLS[id].damage) =>
  powerOf(p, SKILLS[id].type ?? 'physical', arena.time) * share * aim.gain;

/** Whom Life Drain takes: the nearest to the aim that the caster can see. */
const prey = (arena: Arena, p: Player, aim: Aim): Unit[] =>
  arena.enemiesWithin(p, p.x, p.z, SKILLS.lifeDrain.range)
    .filter((u) => (u.kind === 'player' ? arena.seesPlayer(p, u) : arena.sees(p, u)))
    .sort((a, b) => distance(a.x, a.z, aim.x, aim.z) - distance(b.x, b.z, aim.x, aim.z))
    .slice(0, aim.last ? 2 : 1);

const EFFECT: Record<SkillId, (arena: Arena, p: Player, aim: Aim) => void> = {
  bullRush(arena, p, aim) {
    const v = pushFor(SKILLS.bullRush.range, STEP);
    p.vx = Math.sin(aim.a) * v;
    p.vz = Math.cos(aim.a) * v;
    p.dash = { until: arena.time + 0.35, hit: new Set() };
  },

  falconDive(arena, p, aim) {
    whileAble(arena, p, 0.16, () => shoot(arena, p, 'falcon', aim.a, SKILLS.falconDive.range, power(arena, p, 'falconDive', aim)));
  },

  fireball(arena, p, aim) {
    whileAble(arena, p, 0.17, () => shoot(arena, p, 'fireball', aim.a, SKILLS.fireball.range));
  },

  vanish(arena, p) {
    p.shownUntil = 0;
    p.vanishUntil = arena.time + SKILLS.vanish.lasts;
    p.ambushUntil = p.vanishUntil + EFFECTS.ambushSeconds;
  },

  fireBomb(arena, p, aim) {
    const { radius } = SKILLS.fireBomb;
    whileAble(arena, p, 0.24, () =>
      arena.after(0.55, () => {
        arena.emit({ e: 'blast', what: 'bomb', x: aim.x, z: aim.z, r: radius }, aim);
        hurtArea(arena, aim.x, aim.z, radius, { type: 'magic', by: p, damage: power(arena, p, 'fireBomb', aim), push: 1 });
        if (aim.last) spread(arena, 'fire', p, aim, radius, LAST.fireSeconds, power(arena, p, 'fireBomb', aim, LAST.fireShare));
      }),
    );
  },

  lightning(arena, p, aim) {
    const usual = 3;
    const { lasts, radius } = SKILLS.lightning;
    const strikes = usual + (aim.last ? LAST.bolts : 0);
    for (let i = 0; i < strikes; i++) {
      arena.after(0.25 + (i * lasts) / strikes, () => {
        arena.emit({ e: 'bolt', x: aim.x, z: aim.z, from: p.id }, aim);
        hurtArea(arena, aim.x, aim.z, radius, { type: 'magic', by: p, damage: power(arena, p, 'lightning', aim) / usual });
      });
    }
  },

  frostBeam(arena, p, aim) {
    const { lasts, range, radius } = SKILLS.frostBeam;
    const ticks = 6;
    const every = (lasts - 0.2) / ticks;
    const cold = new Map<number, number>();
    for (let i = 0; i < ticks; i++) {
      whileAble(arena, p, 0.14 + i * every, () => {
        p.a = Math.atan2(p.aim.x - p.x, p.aim.z - p.z);
        for (const u of arena.enemies(p)) {
          const d = distance(u.x, u.z, p.x, p.z);
          const off = angleBetween(Math.atan2(u.x - p.x, u.z - p.z), p.a);
          if (d > range + u.r || Math.abs(off) > Math.PI / 2 || Math.abs(Math.sin(off) * d) > radius + u.r) continue;
          if (walled(arena.map, p, u)) continue;
          const times = (cold.get(u.id) ?? 0) + 1;
          cold.set(u.id, times);
          const frozen = aim.last && times === Math.ceil(LAST.frozenAfter / every);
          hurt(arena, u, power(arena, p, 'frostBeam', aim) / ticks, {
            type: 'magic', by: p, from: p, a: p.a, slow: EFFECTS.slowSeconds, stun: frozen ? LAST.frozenSeconds : 0,
          });
        }
      });
    }
  },

  poisonRing(arena, p, aim) {
    const { radius, lasts } = SKILLS.poisonRing;
    const at = { x: p.x, z: p.z };
    const once = new Set<number>();
    arena.after(0.3, () => {
      arena.emit({ e: 'blast', what: 'ring', x: at.x, z: at.z, r: radius }, at);
      for (let i = 1; i <= 10; i++) {
        arena.after(i * 0.1, () =>
          hurtArea(arena, at.x, at.z, (radius * i) / 10, { type: 'magic', by: p, damage: power(arena, p, 'poisonRing', aim), push: 0.5, once }),
        );
      }
      spread(arena, 'poison', p, at, aim.last ? LAST.cloudRadius : EFFECTS.cloudRadius, lasts, power(arena, p, 'poisonRing', aim) / lasts);
    });
  },

  walkingBomb(arena, p, aim) {
    const { damage, lasts } = SKILLS.walkingBomb;
    summon(arena, p, 'bloater', damage * aim.gain, lasts, aim.a, aim.last ? LAST.bombCloudShare * aim.gain : 0);
  },

  lifeDrain(arena, p, aim) {
    const { lasts } = SKILLS.lifeDrain;
    const ticks = 8;
    for (const u of prey(arena, p, aim)) {
      let held = true;
      for (let i = 1; i <= ticks; i++) {
        whileAble(arena, p, (i * lasts) / ticks, () => {
          held &&= !u.dead && distance(p.x, p.z, u.x, u.z) <= EFFECTS.drainBreaks && !walled(arena.map, p, u)
            && (u.kind === 'monster' || arena.seesPlayer(p, u));
          if (!held) return;
          arena.emit({ e: 'drain', id: p.id, to: u.id }, p, p);
          const dealt = hurt(arena, u, power(arena, p, 'lifeDrain', aim) / ticks, { type: 'magic', by: p });
          heal(arena, p, dealt * EFFECTS.drainHeal);
        });
      }
    }
  },

  witheringCurse(arena, p, aim) {
    const { radius, lasts } = SKILLS.witheringCurse;
    whileAble(arena, p, 0.25, () => {
      arena.emit({ e: 'blast', what: 'curse', x: aim.x, z: aim.z, r: radius }, aim);
      for (const u of arena.enemiesWithin(p, aim.x, aim.z, radius)) {
        hurt(arena, u, power(arena, p, 'witheringCurse', aim), { type: 'magic', by: p });
        if (u.dead || immortal(u, arena.time)) continue;
        u.cursedUntil = arena.time + lasts;
        if (aim.last) u.witheredUntil = arena.time + lasts;
      }
    });
  },

  groundSlam(arena, p, aim) {
    const { radius, lasts, damage } = SKILLS.groundSlam;
    const slam = (share: number, push: number, stun: number) => {
      arena.emit({ e: 'blast', what: 'slam', x: p.x, z: p.z, r: radius }, p);
      hurtArea(arena, p.x, p.z, radius, { type: 'physical', by: p, from: p, damage: power(arena, p, 'groundSlam', aim, share), push, stun });
    };
    whileAble(arena, p, 0.3, () => slam(damage, 2, lasts));
    if (aim.last) whileAble(arena, p, 0.3 + LAST.slamAfter, () => slam(LAST.slamShare, 0.6, 0));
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
      const metres = massive(caught) ? 0 : Math.max(0, distance(p.x, p.z, caught.x, caught.z) - p.r - caught.r - 0.3);
      hurt(arena, caught, power(arena, p, 'grapplingHook', aim), {
        type: 'physical', by: p, from: p, a: back, push: metres, stun: aim.last ? LAST.hookStun : 0,
      });
    });
  },

  callHound(arena, p, aim) {
    const { damage, lasts } = SKILLS.callHound;
    for (const side of aim.last ? [-0.6, 0.6] : [0]) summon(arena, p, 'hound', damage * aim.gain, lasts, p.a + side);
  },

  rollingBoulder(arena, p, aim) {
    whileAble(arena, p, 0.25, () =>
      shoot(arena, p, 'boulder', aim.a, SKILLS.rollingBoulder.range, power(arena, p, 'rollingBoulder', aim), aim.last ? LAST.boulderStun : 0));
  },

  bearTrap(arena, p, aim) {
    const mine = arena.traps.filter((t) => t.by === p);
    if (mine.length >= (aim.last ? 2 : 1)) arena.traps.splice(arena.traps.indexOf(mine[0]), 1);
    const { lasts } = SKILLS.bearTrap;
    arena.traps.push({ id: arena.id(), by: p, x: p.x, z: p.z, from: arena.time + 0.4, until: arena.time + lasts, gain: aim.gain });
  },

  whirlingBlades(arena, p, aim) {
    p.blades = { until: arena.time + SKILLS.whirlingBlades.lasts + BLADE_STEP / 2, next: arena.time + BLADE_STEP, gain: aim.gain, more: aim.last };
  },

  blink(arena, p, aim) {
    const to = jumpTo(arena.map, p, aim.a, SKILLS.blink.range * aim.gain, p.r);
    p.x = to.x;
    p.z = to.z;
    p.vx = p.vz = 0;
  },

  stoneShield(arena, p, aim) {
    p.shield = p.maxHealth * EFFECTS.shieldShare * aim.gain;
    p.shieldUntil = arena.time + SKILLS.stoneShield.lasts;
    p.shieldBurst = aim.last ? LAST.stonesDamage * aim.gain : 0;
  },

  mend(arena, p, aim) {
    p.mendUntil = arena.time + SKILLS.mend.lasts;
    p.mendGain = aim.gain;
    p.mendFirm = aim.last;
  },

  smokeScreen(arena, p, aim) {
    const { radius, lasts } = SKILLS.smokeScreen;
    smoke(arena, p, p, radius, lasts * aim.gain, aim.last ? LAST.smokeSlow : 0);
  },

  warCry(arena, p, aim) {
    p.hasteUntil = arena.time + SKILLS.warCry.lasts * aim.gain;
    p.hasteRuns = aim.last;
  },

  skyfall(arena, p, aim) {
    const { radius, lasts, cast: air, damage } = SKILLS.skyfall;
    const to = settle(arena.map, aim, p.r);
    arena.emit({ e: 'warn', x: to.x, z: to.z, r: radius, lasts: air }, to, p);
    const crash = (share: number, push: number, stun: number) => {
      arena.emit({ e: 'blast', what: 'skyfall', x: to.x, z: to.z, r: radius }, to);
      hurtArea(arena, to.x, to.z, radius, { type: 'physical', by: p, from: p, damage: power(arena, p, 'skyfall', aim, share), push, stun });
    };
    arena.after(air, () => {
      if (p.dead) return;
      p.x = to.x;
      p.z = to.z;
      p.vx = p.vz = 0;
      crash(damage, 1.2, lasts);
      if (aim.last) arena.after(LAST.skyfallAfter, () => crash(LAST.skyfallDamage, 0.4, 0));
    });
  },

  earthsplitter(arena, p, aim) {
    const { damage, lasts } = SKILLS.earthsplitter;
    whileAble(arena, p, 0.4, () => {
      // Where the cracks meet only the strongest one counts.
      const once = new Set<number>();
      crack(arena, p, aim.a, power(arena, p, 'earthsplitter', aim, damage), lasts, once);
      if (!aim.last) return;
      for (const side of [-1, 1]) {
        crack(arena, p, aim.a + side * LAST.crackAngle, power(arena, p, 'earthsplitter', aim, LAST.crackDamage), lasts, once);
      }
    });
  },

  thunderstorm(arena, p, aim) {
    const { radius, lasts } = SKILLS.thunderstorm;
    for (let i = 0; i < lasts; i++) {
      arena.after(0.4 + i, () => {
        if (p.dead) return;
        for (const u of arena.enemiesWithin(p, p.x, p.z, radius)) {
          arena.emit({ e: 'bolt', x: u.x, z: u.z }, u, u.kind === 'player' ? u : null);
          hurt(arena, u, power(arena, p, 'thunderstorm', aim), {
            type: 'magic', by: p, a: Math.atan2(u.x - p.x, u.z - p.z), slow: aim.last ? LAST.stormSlowSeconds : 0, slowBy: LAST.stormSlow,
          });
        }
      });
    }
  },

  meteorShower(arena, p, aim) {
    const { radius, lasts } = SKILLS.meteorShower;
    const { meteors, meteorBlast } = EFFECTS;
    const falls = 0.6;
    for (let i = 0; i < meteors; i++) {
      arena.after((i * (lasts - falls)) / (meteors - 1), () => {
        // The first one hits the middle, the others anywhere around it.
        const [a, d] = [arena.random() * Math.PI * 2, i ? Math.sqrt(arena.random()) * radius : 0];
        const at = shelteredAim(arena.map, aim, { x: aim.x + Math.sin(a) * d, z: aim.z + Math.cos(a) * d });
        arena.emit({ e: 'meteor', ...at, lasts: falls }, at);
        arena.after(falls, () => {
          arena.emit({ e: 'blast', what: 'meteor', ...at, r: meteorBlast }, at);
          hurtArea(arena, at.x, at.z, meteorBlast, { type: 'magic', by: p, damage: power(arena, p, 'meteorShower', aim), push: 0.5 });
          if (aim.last) spread(arena, 'fire', p, at, meteorBlast, LAST.meteorFireSeconds, power(arena, p, 'meteorShower', aim, LAST.fireShare));
        });
      });
    }
  },

  gravityWell(arena, p, aim) {
    const { radius, lasts } = SKILLS.gravityWell;
    const every = 0.1;
    whileAble(arena, p, 0.35, () => {
      arena.emit({ e: 'well', x: aim.x, z: aim.z, r: radius, lasts }, aim);
      for (let i = 0; i < Math.round(lasts / every); i++) {
        arena.after(i * every, () => {
          for (const u of arena.enemiesWithin(p, aim.x, aim.z, radius)) {
            const d = distance(u.x, u.z, aim.x, aim.z);
            shove(arena, u, Math.atan2(aim.x - u.x, aim.z - u.z), Math.min(WELL_PULL * every, d));
          }
        });
      }
      arena.after(lasts, () => {
        const r = EFFECTS.wellBlast;
        arena.emit({ e: 'blast', what: 'well', x: aim.x, z: aim.z, r }, aim);
        hurtArea(arena, aim.x, aim.z, r, {
          type: 'magic', by: p, damage: power(arena, p, 'gravityWell', aim), push: 1, stun: aim.last ? LAST.wellStun : 0,
        });
      });
    });
  },

  berserk(arena, p, aim) {
    p.berserkUntil = arena.time + SKILLS.berserk.lasts * aim.gain;
    p.berserkGrows = aim.last;
    p.stunUntil = p.slowUntil = p.rootUntil = 0;
  },
};

/** Metres per second Gravity Well drags: slower than running, so there is a way out. */
const WELL_PULL = 3;
const BLADE_STEP = 0.5;

/** One crack in the ground, up to the first wall. */
function crack(arena: Arena, p: Player, a: number, damage: number, stun: number, once: Set<number>) {
  const { range, radius } = SKILLS.earthsplitter;
  const at = { x: p.x, z: p.z };
  const [sin, cos] = [Math.sin(a), Math.cos(a)];
  let long = 0;
  while (long < range && !solidAt(arena.map, at.x + sin * (long + 0.25), at.z + cos * (long + 0.25))) long += 0.25;
  arena.emit({ e: 'crack', ...at, a, long }, at, p);
  for (const u of arena.enemies(p)) {
    const [dx, dz] = [u.x - at.x, u.z - at.z];
    const along = dx * sin + dz * cos;
    if (along < -u.r || along > long + u.r || Math.abs(dx * cos - dz * sin) > radius + u.r) continue;
    if (once.has(u.id) || walled(arena.map, at, u)) continue;
    once.add(u.id);
    hurt(arena, u, damage, { type: 'physical', by: p, from: p, a, push: 0.4, stun });
  }
}

/** Rams whatever the charge passes, once each. */
export function runDash(arena: Arena, p: Player) {
  if (!p.dash) return;
  for (const u of arena.enemiesWithin(p, p.x, p.z, SKILLS.bullRush.radius)) {
    if (p.dash.hit.has(u.id)) continue;
    p.dash.hit.add(u.id);
    hurt(arena, u, powerOf(p, 'physical', arena.time) * SKILLS.bullRush.damage, { type: 'physical', by: p, from: p, a: p.a, push: 1 });
  }
  if (arena.time >= p.dash.until) p.dash = null;
}

/** Whirling Blades cut everybody close by, twice a second. */
export function tickBlades(arena: Arena, p: Player) {
  const { blades } = p;
  if (!blades || arena.time + 1e-6 < blades.next) return;
  blades.next += BLADE_STEP;
  const { damage, radius } = SKILLS.whirlingBlades;
  const each = powerOf(p, 'physical', arena.time) * (blades.more ? LAST.bladesDamage : damage) * blades.gain * BLADE_STEP;
  for (const u of arena.enemiesWithin(p, p.x, p.z, radius)) {
    hurt(arena, u, each, { type: 'physical', by: p, from: p, a: Math.atan2(u.x - p.x, u.z - p.z) });
  }
  if (blades.next > blades.until) p.blades = null;
}

/** Bear Traps snap at the first enemy that steps in. The immortal walk over them. */
export function tickTraps(arena: Arena) {
  arena.traps = arena.traps.filter((t) => {
    if (arena.time >= t.until) return false;
    if (arena.time < t.from) return true;
    const { radius, damage } = SKILLS.bearTrap;
    const caught = arena.enemiesWithin(t.by, t.x, t.z, 0).find((u) => distance(u.x, u.z, t.x, t.z) < radius && !immortal(u, arena.time));
    if (!caught) return true;
    arena.emit({ e: 'snap', x: t.x, z: t.z }, t);
    hurt(arena, caught, powerOf(t.by, 'physical', arena.time) * damage * t.gain, { type: 'physical', by: t.by, root: EFFECTS.trapHold });
    return false;
  });
}

/** Seconds left of a cooldown, for the interface. */
export const secondsLeft = (arena: Arena, p: Player, slot: number) => clamp(p.ready[slot] - arena.time, 0, RULES.bossRespawnSeconds);
