import type { Migration } from '@cortex/platform-db';

export const m0001: Migration = {
  id: '0001',
  description: 'deck, spreads, sessions, settings',
  up: (db) => db.exec(`
    CREATE TABLE card (
      id TEXT PRIMARY KEY, "group" TEXT NOT NULL CHECK ("group" IN ('major','water','air','fire','earth')),
      number INTEGER, status TEXT NOT NULL CHECK (status IN ('draft','published')), image_path TEXT,
      created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
    CREATE TABLE card_text (
      card_id TEXT NOT NULL REFERENCES card(id) ON DELETE CASCADE, locale TEXT NOT NULL,
      name TEXT NOT NULL, subtitle TEXT NOT NULL, potential TEXT NOT NULL, shadow TEXT NOT NULL,
      question TEXT NOT NULL, move TEXT NOT NULL, PRIMARY KEY (card_id, locale));
    CREATE TABLE spread (
      id INTEGER PRIMARY KEY, slug TEXT NOT NULL UNIQUE, card_count INTEGER NOT NULL CHECK (card_count BETWEEN 1 AND 10),
      status TEXT NOT NULL CHECK (status IN ('draft','published')), sort INTEGER NOT NULL);
    CREATE TABLE spread_text (
      spread_id INTEGER NOT NULL REFERENCES spread(id) ON DELETE CASCADE, locale TEXT NOT NULL,
      name TEXT NOT NULL, purpose TEXT NOT NULL, PRIMARY KEY (spread_id, locale));
    CREATE TABLE spread_position (
      spread_id INTEGER NOT NULL REFERENCES spread(id) ON DELETE CASCADE, idx INTEGER NOT NULL, locale TEXT NOT NULL,
      label TEXT NOT NULL, meaning TEXT NOT NULL, PRIMARY KEY (spread_id, idx, locale));
    CREATE TABLE session (
      id TEXT PRIMARY KEY, user_id TEXT NOT NULL, locale TEXT NOT NULL, situation TEXT NOT NULL,
      spread_id INTEGER NOT NULL REFERENCES spread(id),
      status TEXT NOT NULL CHECK (status IN ('open','closed','crisis')), created_at TEXT NOT NULL, closed_at TEXT);
    CREATE INDEX session_user ON session(user_id, created_at);
    CREATE TABLE session_card (
      session_id TEXT NOT NULL REFERENCES session(id) ON DELETE CASCADE, position_idx INTEGER NOT NULL,
      card_id TEXT NOT NULL REFERENCES card(id), insight TEXT, move_accepted INTEGER NOT NULL DEFAULT 0,
      checkin_due_at TEXT, checkin_note TEXT, checkin_at TEXT, PRIMARY KEY (session_id, position_idx));
    CREATE TABLE message (
      id INTEGER PRIMARY KEY, session_id TEXT NOT NULL REFERENCES session(id) ON DELETE CASCADE,
      position_idx INTEGER NOT NULL, role TEXT NOT NULL CHECK (role IN ('user','ai')), body TEXT NOT NULL, created_at TEXT NOT NULL);
    CREATE INDEX message_session ON message(session_id, position_idx, id);
    CREATE TABLE settings (key TEXT PRIMARY KEY, value INTEGER NOT NULL);
  `),
};
