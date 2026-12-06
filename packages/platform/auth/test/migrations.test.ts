import { describe, expect, it } from 'vitest';
import { openDb, runMigrations } from '@cortex/platform-db';
import { authMigrations } from '../src/migrations';

const columns = (db: ReturnType<typeof openDb>) =>
  (db.prepare('PRAGMA table_info(share_link)').all() as { name: string; notnull: number }[]).map((c) => [c.name, c.notnull] as const);

describe('auth migrations', () => {
  it('adds a nullable token_enc column and leaves existing links NULL', () => {
    const db = openDb(':memory:');
    runMigrations(db, authMigrations.slice(0, 1));
    db.prepare(`INSERT INTO share_link (id, app, token_hash, label, created_by, created_at) VALUES ('l1', 'aporia', 'h', 'old', 'u', 'now')`).run();
    expect(columns(db).some(([n]) => n === 'token_enc')).toBe(false);
    runMigrations(db, authMigrations);
    expect(columns(db)).toContainEqual(['token_enc', 0]);
    expect(db.prepare('SELECT token_enc FROM share_link WHERE id = ?').pluck().get('l1')).toBeNull();
  });
  it('is idempotent through the runner', () => {
    const db = openDb(':memory:');
    runMigrations(db, authMigrations);
    expect(runMigrations(db, authMigrations)).toEqual([]);
    expect(columns(db).filter(([n]) => n === 'token_enc')).toHaveLength(1);
  });
});
