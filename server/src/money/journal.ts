import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { RecordKind, RoomHistory, RoomRecord, RoomSummary } from '@arena/shared';
import { feeOf, type ChainOp } from './chain.ts';

export type CharacterStatus = 'reserved' | 'alive' | 'loose' | 'closed';
export interface JournalCharacter {
  code: string;
  room: string;
  owner: string;
  balance: bigint;
  status: CharacterStatus;
}
interface Row {
  code: string;
  room: string;
  owner: string;
  balance: string;
  status: CharacterStatus;
}

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS rooms (code TEXT PRIMARY KEY, opened_at INTEGER NOT NULL, closed INTEGER NOT NULL DEFAULT 0);
  CREATE TABLE IF NOT EXISTS characters (
    code TEXT PRIMARY KEY, room TEXT NOT NULL, owner TEXT NOT NULL, balance TEXT NOT NULL, status TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS records (
    id INTEGER PRIMARY KEY, room TEXT NOT NULL, kind TEXT NOT NULL, character TEXT NOT NULL, other TEXT,
    amount TEXT NOT NULL, fee TEXT NOT NULL, tx TEXT NOT NULL, at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS records_by_room ON records (room);
`;

/**
 * The server's own copy of what the chain has confirmed. It feeds the history pages, because public
 * nodes forget events after about a week, and tells a restarted server whom it still owes money.
 */
export class Journal {
  private readonly db: DatabaseSync;

  constructor(file: string) {
    if (file !== ':memory:') mkdirSync(path.dirname(file), { recursive: true });
    this.db = new DatabaseSync(file);
    this.db.exec(`PRAGMA journal_mode = WAL; ${SCHEMA}`);
  }

  openRoom(room: string) {
    this.db.prepare('INSERT INTO rooms (code, opened_at) VALUES (?, ?)').run(room, Date.now());
  }

  closeRoom(room: string) {
    this.db.prepare('UPDATE rooms SET closed = 1 WHERE code = ?').run(room);
  }

  /** Written before the player signs, so a stake can be found again after a crash. */
  reserve(code: string, room: string, owner: string) {
    this.db.prepare("INSERT INTO characters VALUES (?, ?, ?, '0', 'reserved')").run(code, room, owner);
  }

  forget(code: string) {
    this.db.prepare("DELETE FROM characters WHERE code = ? AND status = 'reserved'").run(code);
  }

  staked(code: string, amount: bigint, tx: string) {
    const c = this.character(code);
    if (!c || c.status !== 'reserved') return;
    this.set(code, amount, 'alive');
    this.record(c.room, 'stake', code, null, amount, 0n, tx);
  }

  character(code: string): JournalCharacter | null {
    const row = this.db.prepare('SELECT * FROM characters WHERE code = ?').get(code) as unknown as Row | undefined;
    return row ? { ...row, balance: BigInt(row.balance) } : null;
  }

  /** Characters that still hold money, or might after an unseen stake. */
  open(): JournalCharacter[] {
    const rows = this.db.prepare("SELECT * FROM characters WHERE status <> 'closed'").all() as unknown as Row[];
    return rows.map((row) => ({ ...row, balance: BigInt(row.balance) }));
  }

  /** Follows a confirmed report, the same way the contract did. */
  apply(ops: ChainOp[], tx: string) {
    this.db.exec('BEGIN');
    try {
      for (const op of ops) this.follow(op, tx);
      this.db.exec('COMMIT');
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }

  private follow(op: ChainOp, tx: string) {
    if (op.op === 'start' || op.op === 'beat') return;
    const at = (code: string) => this.character(code) ?? { balance: 0n };
    if (op.op === 'kill' || op.op === 'pick') {
      const [from, to] = op.op === 'kill' ? [op.victim, op.killer] : [op.from, op.to];
      const { balance } = at(from);
      this.set(to, at(to).balance + balance, 'alive');
      this.set(from, 0n, 'closed');
      this.record(op.room, op.op, to, from, balance, 0n, tx);
      return;
    }
    const { balance } = at(op.character);
    if (op.op === 'fall') {
      this.set(op.character, balance, 'loose');
      this.record(op.room, 'fall', op.character, null, balance, 0n, tx);
      return;
    }
    const fee = op.op === 'extract' ? feeOf(balance) : 0n;
    this.set(op.character, 0n, 'closed');
    this.record(op.room, op.op, op.character, null, balance - fee, fee, tx);
  }

  /** The player took the money back without the server. */
  reclaimed(code: string, amount: bigint, tx: string) {
    const c = this.character(code);
    if (!c) return;
    this.set(code, 0n, 'closed');
    this.record(c.room, 'reclaim', code, null, amount, 0n, tx);
  }

  private set(code: string, balance: bigint, status: CharacterStatus) {
    this.db.prepare('UPDATE characters SET balance = ?, status = ? WHERE code = ?').run(balance.toString(), status, code);
  }

  private record(room: string, kind: RecordKind, character: string, other: string | null, amount: bigint, fee: bigint, tx: string) {
    this.db
      .prepare('INSERT INTO records (room, kind, character, other, amount, fee, tx, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run(room, kind, character, other, amount.toString(), fee.toString(), tx, Date.now());
  }

  rooms(limit = 30): RoomSummary[] {
    const rows = this.db
      .prepare(
        `SELECT r.code, r.opened_at, r.closed, COUNT(s.id) AS characters, COALESCE(SUM(CAST(s.amount AS INTEGER)), 0) AS staked
         FROM rooms r LEFT JOIN records s ON s.room = r.code AND s.kind = 'stake'
         GROUP BY r.code HAVING characters > 0 ORDER BY r.opened_at DESC LIMIT ?`,
      )
      .all(limit) as { code: string; opened_at: number; closed: number; characters: number; staked: number }[];
    return rows.map((r) => ({
      room: r.code, openedAt: r.opened_at, closed: r.closed === 1, characters: r.characters, staked: String(r.staked),
    }));
  }

  history(room: string): RoomHistory | null {
    const summary = this.rooms(-1).find((r) => r.room === room);
    if (!summary) return null;
    const records = this.db
      .prepare('SELECT kind, character, other, amount, fee, tx, at FROM records WHERE room = ? ORDER BY id')
      .all(room) as unknown as RoomRecord[];
    return { ...summary, records: records.map((r) => ({ ...r })) };
  }
}
