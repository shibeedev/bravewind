import { EFFECTS, PASSIVES, SKILLS, solidAt, type ShotKind } from '@arena/shared';
import type { Arena } from './arena.ts';
import { basicHit, hurt, hurtArea } from './damage.ts';
import { blowOf, powerOf } from './stats.ts';
import type { Player, Shot, Unit } from './types.ts';

const SPEED: Record<ShotKind, number> = { arrow: 24, orb: 15, falcon: 26, fireball: 17, bomb: 14, bullet: 40, boulder: 11 };
const WIDTH = 0.22;
/** These go on through every target, and throw it back this far. */
const THROUGH: Partial<Record<ShotKind, number>> = { falcon: 0.4, boulder: 1.5 };

export function shoot(arena: Arena, by: Player, kind: ShotKind, a: number, reach: number, power = 0, stun = 0) {
  const shot: Shot = { id: arena.id(), kind, by, x: by.x, z: by.z, a, speed: SPEED[kind], left: reach, hit: new Set(), power, stun };
  arena.shots.push(shot);
  arena.emit({ e: 'shoot', id: shot.id, shot: kind, x: by.x, z: by.z, a, speed: shot.speed, reach }, by, by);
}

export function tickShots(arena: Arena, dt: number) {
  const done = new Set<Shot>();
  for (const s of arena.shots) {
    const step = Math.min(s.left, s.speed * dt);
    const parts = Math.ceil(step / 0.25);
    for (let i = 0; i < parts && !done.has(s); i++) {
      const { x, z } = s;
      s.x += (Math.sin(s.a) * step) / parts;
      s.z += (Math.cos(s.a) * step) / parts;
      if (solidAt(arena.map, s.x, s.z)) {
        // Ends on this side of the wall, so a blast does not go off inside it.
        [s.x, s.z] = [x, z];
        done.add(s);
        land(arena, s, null);
      } else if (fly(arena, s)) done.add(s);
    }
    s.left -= step;
    if (!done.has(s) && s.left <= 1e-6) {
      done.add(s);
      land(arena, s, null);
    }
  }
  if (done.size) arena.shots = arena.shots.filter((s) => !done.has(s));
}

/** Returns true when the shot is over. */
function fly(arena: Arena, s: Shot): boolean {
  for (const u of arena.enemiesWithin(s.by, s.x, s.z, s.kind === 'boulder' ? SKILLS.rollingBoulder.radius : WIDTH)) {
    if (s.hit.has(u.id)) continue;
    s.hit.add(u.id);
    const push = THROUGH[s.kind];
    if (push) {
      hurt(arena, u, s.power, { type: 'physical', by: s.by, from: s.by, a: s.a, push, stun: s.stun });
      continue;
    }
    land(arena, s, u);
    return true;
  }
  return false;
}

function land(arena: Arena, s: Shot, target: Unit | null) {
  const { by } = s;
  const { damage: power, type } = blowOf(by, arena.time);
  // Whoever saw the shot leave sees it end, also inside a house.
  arena.emit({ e: 'shotEnd', shot: s.id, x: s.x, z: s.z, hit: target !== null }, s, by);
  if (s.kind === 'arrow' && target) {
    basicHit(arena, by, target, power, { type, from: by, a: s.a, push: 0.2 });
  } else if (s.kind === 'bullet' && target) {
    basicHit(arena, by, target, s.power, { type: 'physical', from: by, a: s.a, push: 0.04 });
  } else if (s.kind === 'orb') {
    arena.emit({ e: 'blast', what: 'orb', x: s.x, z: s.z, r: PASSIVES.orbBlast }, s);
    for (const u of arena.enemiesWithin(by, s.x, s.z, PASSIVES.orbBlast)) basicHit(arena, by, u, power, { type, from: by, a: s.a, push: 0.2 });
  } else if (s.kind === 'fireball') {
    const magic = powerOf(by, 'magic', arena.time);
    const { radius, damage, lasts } = SKILLS.fireball;
    arena.emit({ e: 'blast', what: 'fireball', x: s.x, z: s.z, r: radius }, s);
    hurtArea(arena, s.x, s.z, radius, {
      type: 'magic', by, from: by, damage: magic * damage, push: 0.7, burn: { total: magic * EFFECTS.burnShare, seconds: lasts },
    });
  }
}
