import { GATES, RULES, distance } from '@arena/shared';
import type { Arena } from './arena.ts';

/** At most one notice per player in this many seconds, so stepping in and out cannot flood the room. */
const NOTICE_GAP = 10;

/** Opens the exits in turn and lets players leave who stand still in the open one. */
export function tickExits(arena: Arena, dt: number) {
  if (arena.time >= arena.exit.until) {
    const others = GATES.map((_, i) => i).filter((i) => i !== arena.exit.open);
    arena.exit = { open: others[Math.floor(arena.random() * others.length)], until: arena.exit.until + RULES.exitRotateSeconds };
  }
  const gate = GATES[arena.exit.open];
  for (const p of [...arena.players.values()]) {
    const inside = distance(p.x, p.z, gate.x, gate.z) <= RULES.exitRadius;
    if (!inside || !p.connected) {
      p.leaving = 0;
      continue;
    }
    if (arena.time < p.immortalUntil) {
      p.leaving = 0;
      if (arena.time - p.noticeAt >= NOTICE_GAP) {
        p.noticeAt = arena.time;
        p.notices.push({ n: 'exitImmortal' });
      }
      continue;
    }
    if (p.running) {
      p.leaving = 0;
      continue;
    }
    if (p.leaving === 0 && arena.time - p.noticeAt >= NOTICE_GAP) {
      p.noticeAt = arena.time;
      arena.notifyAll({ n: 'leaving' });
    }
    p.leaving += dt;
    if (p.leaving >= RULES.extractSeconds) {
      arena.ledger.extract(p.code);
      arena.remove(p, 'extracted');
    }
  }
}
