import Database from 'better-sqlite3';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

export type Db = Database.Database;

export interface Migration {
  id: string;
  description: string;
  up(db: Db): void;
}

const ID_PATTERN = /^([a-z]+-)?\d{4}$/;

export function openDb(file: string): Db {
  if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true });
  const db = new Database(file);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.pragma('secure_delete = ON');
  db.pragma('busy_timeout = 5000');
  return db;
}

export function runMigrations(db: Db, migrations: readonly Migration[]): string[] {
  for (const mig of migrations) {
    if (!ID_PATTERN.test(mig.id)) {
      throw new Error(`Migration id "${mig.id}" must look like NNNN or prefix-NNNN (e.g. 0001, ai-0001).`);
    }
  }
  const ids = migrations.map((x) => x.id);
  const dup = ids.find((id, i) => ids.indexOf(id) !== i);
  if (dup) throw new Error(`Duplicate migration id "${dup}". Give each migration a unique NNNN prefix.`);

  db.exec('CREATE TABLE IF NOT EXISTS migrations (id TEXT PRIMARY KEY, description TEXT NOT NULL, applied_at TEXT NOT NULL)');
  const done = new Set(db.prepare('SELECT id FROM migrations').pluck().all() as string[]);
  const applied: string[] = [];
  for (const mig of [...migrations].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))) {
    if (done.has(mig.id)) continue;
    let ran = false;
    try {
      db.transaction(() => {
        if (db.prepare('SELECT 1 FROM migrations WHERE id = ?').get(mig.id)) return;
        mig.up(db);
        db.prepare('INSERT INTO migrations (id, description, applied_at) VALUES (?, ?, ?)').run(mig.id, mig.description, new Date().toISOString());
        ran = true;
      }).immediate();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      throw new Error(`Migration ${mig.id} (${mig.description}) failed: ${msg}. Earlier migrations remain applied; fix this one and re-run.`, { cause: err });
    }
    if (!ran) continue;
    applied.push(mig.id);
  }
  return applied;
}
