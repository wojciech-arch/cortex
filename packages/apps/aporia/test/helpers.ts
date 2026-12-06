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

/** Copies every Polish card, spread, position and rule text into `locale`, so that language is complete. */
export function translateAll(db: Db, locale: 'en'): Db {
  db.prepare(`INSERT OR REPLACE INTO card_text (card_id, locale, name, subtitle, archetype, essence, potential, shadow, question, move, author_notes)
    SELECT card_id, ?, name, subtitle, archetype, essence, potential, shadow, question, move, author_notes FROM card_text WHERE locale = 'pl'`).run(locale);
  db.prepare(`INSERT OR REPLACE INTO spread_text (spread_id, locale, name, purpose) SELECT spread_id, ?, name, purpose FROM spread_text WHERE locale = 'pl'`).run(locale);
  db.prepare(`INSERT OR REPLACE INTO spread_position (spread_id, idx, locale, label, meaning)
    SELECT spread_id, idx, ?, label, meaning FROM spread_position WHERE locale = 'pl'`).run(locale);
  db.prepare(`INSERT OR REPLACE INTO rule_text (rule_id, locale, title, body) SELECT rule_id, ?, title, body FROM rule_text WHERE locale = 'pl'`).run(locale);
  return db;
}
