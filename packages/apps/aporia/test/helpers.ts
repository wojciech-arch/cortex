import { openDb, runMigrations, type Db } from '@cortex/platform-db';
import { migrations } from '../src/server/migrations';

export function freshDb(): Db {
  const db = openDb(':memory:');
  runMigrations(db, migrations);
  return db;
}

/** Axioms have no move, so tests that accept a move draw from the arcana only. */
export function withoutAxioms(db: Db): Db {
  db.prepare(`UPDATE card SET status = 'draft' WHERE "group" = 'axiom'`).run();
  return db;
}

/** Writes a per-card message the way sessions before migration 0005 stored them. */
export function legacyMessage(db: Db, sessionId: string, positionIdx: number, role: 'user' | 'ai', body: string, at: Date): void {
  db.prepare('INSERT INTO message (session_id, position_idx, role, body, created_at) VALUES (?, ?, ?, ?, ?)').run(sessionId, positionIdx, role, body, at.toISOString());
}
