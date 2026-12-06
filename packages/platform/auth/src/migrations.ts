import type { Migration } from '@cortex/platform-db';

export const authMigrations: readonly Migration[] = [
  {
    id: 'auth-0001',
    description: 'share links and phrase credentials',
    up: (db) => db.exec(`
      CREATE TABLE share_link (
        id TEXT PRIMARY KEY, app TEXT NOT NULL, token_hash TEXT NOT NULL UNIQUE, label TEXT NOT NULL,
        max_uses INTEGER, uses INTEGER NOT NULL DEFAULT 0, expires_at TEXT, revoked_at TEXT,
        created_by TEXT NOT NULL, created_at TEXT NOT NULL);
      CREATE TABLE phrase_credential (
        user_id TEXT PRIMARY KEY, lookup TEXT NOT NULL UNIQUE, locale TEXT NOT NULL, created_at TEXT NOT NULL);
    `),
  },
  {
    id: 'auth-0002',
    description: 'share link token encrypted for later copying',
    up: (db) => db.exec('ALTER TABLE share_link ADD COLUMN token_enc TEXT'),
  },
];
