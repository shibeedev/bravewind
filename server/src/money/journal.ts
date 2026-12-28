import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { FighterHistory, RecordKind, RoomHistory, RoomRecord, RoomSummary } from '@arena/shared';
import { feeOf, type ChainOp } from './chain.ts';

export type CharacterStatus = 'reserved' | 'alive' | 'loose' | 'closed';
export interface JournalCharacter {
  code: string;
  room: string;
  owner: string;
  balance: bigint;
  status: CharacterStatus;
  reserved_at: number;
}
interface Row {
  code: string;
  room: string;
  owner: string;
  balance: string;
  status: CharacterStatus;
  reserved_at: number;
}

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS rooms (code TEXT PRIMARY KEY, opened_at INTEGER NOT NULL, closed INTEGER NOT NULL DEFAULT 0);
  CREATE TABLE IF NOT EXISTS characters (
    code TEXT PRIMARY KEY, room TEXT NOT NULL, owner TEXT NOT NULL, balance TEXT NOT NULL, status TEXT NOT NULL,
    reserved_at INTEGER NOT NULL DEFAULT 0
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
    try {
      // One server per data folder: a second one would take the first one's running matches for lost.
      this.db.exec(`PRAGMA locking_mode = EXCLUSIVE; PRAGMA journal_mode = WAL; BEGIN EXCLUSIVE; COMMIT; ${SCHEMA}`);
    } catch (error) {
      if (/locked|busy/i.test(String(error))) throw new Error('Another match server is already using this data folder.');
      throw error;
    }
    if (!this.db.prepare('PRAGMA table_info(characters)').all().some((c) => c.name === 'reserved_at')) {
      this.db.exec('ALTER TABLE characters ADD COLUMN reserved_at INTEGER NOT NULL DEFAULT 0');
    }
  }

  openRoom(room: string) {
    this.db.prepare('INSERT INTO rooms (code, opened_at) VALUES (?, ?)').run(room, Date.now());
  }

  closeRoom(room: string) {
    this.db.prepare('UPDATE rooms SET closed = 1 WHERE code = ?').run(room);
  }

  /** For the start of the server, when no room can be running. */
  closeAllRooms() {
    this.db.exec('UPDATE rooms SET closed = 1');
  }

  /** Written before the player signs, so a stake can be found again after a crash. */
  reserve(code: string, room: string, owner: string) {
    this.db.prepare("INSERT INTO characters VALUES (?, ?, ?, '0', 'reserved', ?)").run(code, room, owner, Date.now());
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

  private characters(where: string, ...values: string[]): JournalCharacter[] {
    const rows = this.db.prepare(`SELECT * FROM characters WHERE ${where}`).all(...values) as unknown as Row[];
    return rows.map((row) => ({ ...row, balance: BigInt(row.balance) }));
  }
  /** Characters whose money is in the contract, of one room or of all. */
  held(room?: string): JournalCharacter[] {
    return room === undefined ? this.characters("status IN ('alive', 'loose')") : this.characters("status IN ('alive', 'loose') AND room = ?", room);
  }
  /** Promised seats nobody is known to have paid for. */
  reserved(): JournalCharacter[] {
    return this.characters("status = 'reserved'");
  }
  aliveOf(owner: string): JournalCharacter[] {
    return this.characters("status = 'alive' AND owner = ?", owner);
  }

  hasTx(tx: string) {
    return this.db.prepare('SELECT 1 FROM records WHERE tx = ? LIMIT 1').get(tx) !== undefined;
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

  private summaries(rest: string, ...values: (string | number)[]): RoomSummary[] {
    const rows = this.db
      .prepare(
        `SELECT r.code, r.opened_at, r.closed, COUNT(s.id) AS characters, COALESCE(SUM(CAST(s.amount AS INTEGER)), 0) AS staked
         FROM rooms r LEFT JOIN records s ON s.room = r.code AND s.kind = 'stake' ${rest}`,
      )
      .all(...values) as { code: string; opened_at: number; closed: number; characters: number; staked: number }[];
    return rows.map((r) => ({
      room: r.code, openedAt: r.opened_at, closed: r.closed === 1, characters: r.characters, staked: String(r.staked),
    }));
  }

  rooms(limit = 30): RoomSummary[] {
    return this.summaries('GROUP BY r.code HAVING characters > 0 ORDER BY r.opened_at DESC LIMIT ?', limit);
  }

  private records(where: string, ...values: string[]): RoomRecord[] {
    const rows = this.db.prepare(`SELECT kind, character, other, amount, fee, tx, at FROM records WHERE ${where} ORDER BY id`).all(...values);
    return rows.map((r) => ({ ...(r as unknown as RoomRecord) }));
  }

  /**
   * Everything that happened to the money of a room. Empty while it runs: it would tell players who
   * carries how much, and lead to the wallets of the others.
   */
  history(room: string): RoomHistory | null {
    const [summary] = this.summaries('WHERE r.code = ? GROUP BY r.code HAVING characters > 0', room);
    return summary ? { ...summary, records: summary.closed ? this.records('room = ?', room) : [] } : null;
  }

  /** The same for one fighter. Only its owner knows the code. Others stay unnamed while the room runs. */
  fighter(code: string): FighterHistory | null {
    const c = this.character(code);
    const room = c && this.history(c.room);
    if (!room) return null;
    const records = this.records("character = ? OR (other = ? AND kind IN ('kill', 'pick'))", code, code);
    const name = (other: string | null) => (other === code || room.closed ? other : null);
    return { room: room.room, characters: room.characters, records: records.map((r) => ({ ...r, character: name(r.character) ?? '', other: name(r.other) })) };
  }
}
