import type { Migration } from '@cortex/platform-db';
import { SEED_RULES } from '../seed/rules.pl';

// Safe to re-run: IF NOT EXISTS and INSERT OR IGNORE leave every row an admin has already edited untouched.
export const m0006: Migration = {
  id: '0006',
  description: 'admin-editable agent principles and manifest rules',
  up: (db) => {
    db.exec(`
      CREATE TABLE IF NOT EXISTS rule (
        id TEXT PRIMARY KEY, kind TEXT NOT NULL CHECK (kind IN ('principle','manifest')),
        position INTEGER NOT NULL, title TEXT NOT NULL, body TEXT NOT NULL,
        updated_at TEXT, updated_by TEXT, UNIQUE (kind, position));
    `);
    const insert = db.prepare('INSERT OR IGNORE INTO rule (id, kind, position, title, body) VALUES (?, ?, ?, ?, ?)');
    for (const r of SEED_RULES) insert.run(r.id, r.kind, r.position, r.title, r.body);
  },
};
