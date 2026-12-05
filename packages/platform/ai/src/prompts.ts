import type { Db } from '@cortex/platform-db';

export interface PromptVersion {
  version: number;
  body: string;
  createdBy: string;
  createdAt: string;
  active: boolean;
}

interface Row { version: number; body: string; created_by: string; created_at: string; active: number }
const toVersion = (r: Row): PromptVersion => ({ version: r.version, body: r.body, createdBy: r.created_by, createdAt: r.created_at, active: r.active === 1 });

const SYSTEM_AUTHOR = 'system';

/**
 * Seeds each default as active v1. A later default replaces the active version only while that version is a
 * system default: once an admin activates their own version, a code change never overrides it.
 * Immediate, so a second instance booting on the same WAL file waits for the write lock instead of failing
 * with SQLITE_BUSY_SNAPSHOT on a stale read.
 */
export function ensureDefaultPrompts(db: Db, app: string, defaults: Readonly<Record<string, string>>): void {
  const exists = db.prepare('SELECT 1 FROM prompt_version WHERE app = ? AND key = ? LIMIT 1').pluck();
  const active = db.prepare('SELECT version, body, created_by FROM prompt_version WHERE app = ? AND key = ? AND active = 1');
  const nextVersion = db.prepare('SELECT COALESCE(MAX(version), 0) + 1 FROM prompt_version WHERE app = ? AND key = ?').pluck();
  const deactivate = db.prepare('UPDATE prompt_version SET active = 0 WHERE app = ? AND key = ?');
  const insertActive = db.prepare('INSERT INTO prompt_version (app, key, version, body, created_by, created_at, active) VALUES (?, ?, ?, ?, ?, ?, 1)');
  db.transaction(() => {
    for (const [key, body] of Object.entries(defaults)) {
      const now = new Date().toISOString();
      if (!exists.get(app, key)) {
        insertActive.run(app, key, 1, body, SYSTEM_AUTHOR, now);
        continue;
      }
      const current = active.get(app, key) as Pick<Row, 'version' | 'body' | 'created_by'> | undefined;
      if (!current || current.created_by !== SYSTEM_AUTHOR || current.body === body) continue;
      const version = nextVersion.get(app, key);
      deactivate.run(app, key);
      insertActive.run(app, key, typeof version === 'number' ? version : current.version + 1, body, SYSTEM_AUTHOR, now);
    }
  }).immediate();
}

export function getActivePrompt(db: Db, app: string, key: string): string | null {
  const v = db.prepare('SELECT body FROM prompt_version WHERE app = ? AND key = ? AND active = 1').pluck().get(app, key);
  return typeof v === 'string' ? v : null;
}

export function listPromptVersions(db: Db, app: string, key: string): PromptVersion[] {
  return (db.prepare('SELECT version, body, created_by, created_at, active FROM prompt_version WHERE app = ? AND key = ? ORDER BY version DESC').all(app, key) as Row[]).map(toVersion);
}

export function createPromptVersion(db: Db, app: string, key: string, body: string, createdBy: string): PromptVersion {
  if (body.trim().length === 0) throw new Error('Prompt body is empty. Write the prompt text before saving a version.');
  return db.transaction(() => {
    const max = db.prepare('SELECT COALESCE(MAX(version), 0) FROM prompt_version WHERE app = ? AND key = ?').pluck().get(app, key);
    const version = (typeof max === 'number' ? max : 0) + 1;
    const createdAt = new Date().toISOString();
    db.prepare('INSERT INTO prompt_version (app, key, version, body, created_by, created_at, active) VALUES (?, ?, ?, ?, ?, ?, 0)').run(app, key, version, body, createdBy, createdAt);
    return { version, body, createdBy, createdAt, active: false };
  })();
}

export function activatePromptVersion(db: Db, app: string, key: string, version: number): void {
  db.transaction(() => {
    const found = db.prepare('SELECT 1 FROM prompt_version WHERE app = ? AND key = ? AND version = ?').pluck().get(app, key, version);
    if (!found) throw new Error(`Prompt "${key}" version ${version} does not exist for ${app}. Pick a version from the list.`);
    db.prepare('UPDATE prompt_version SET active = 0 WHERE app = ? AND key = ?').run(app, key);
    db.prepare('UPDATE prompt_version SET active = 1 WHERE app = ? AND key = ? AND version = ?').run(app, key, version);
  })();
}
