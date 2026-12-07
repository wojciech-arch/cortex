import type { Migration } from '@cortex/platform-db';

export const m0001: Migration = {
  id: '0001',
  description: 'discussions, rounds, messages, case files, safety flags',
  up: (db) => db.exec(`
    CREATE TABLE discussion (
      id TEXT PRIMARY KEY, topic TEXT NOT NULL, created_by TEXT NOT NULL,
      state TEXT NOT NULL CHECK (state IN ('waiting','active','closed')),
      blocked_at TEXT, closed_by TEXT, closed_at TEXT, created_at TEXT NOT NULL);
    CREATE TABLE participant (
      discussion_id TEXT NOT NULL REFERENCES discussion(id) ON DELETE CASCADE, user_id TEXT NOT NULL,
      side TEXT NOT NULL CHECK (side IN ('a','b')), locale TEXT NOT NULL CHECK (locale IN ('pl','en')), joined_at TEXT NOT NULL,
      PRIMARY KEY (discussion_id, side), UNIQUE (discussion_id, user_id));
    CREATE INDEX participant_user ON participant(user_id);
    CREATE TABLE invite (
      id TEXT PRIMARY KEY, discussion_id TEXT NOT NULL REFERENCES discussion(id) ON DELETE CASCADE,
      expires_at TEXT NOT NULL, used_at TEXT, used_by TEXT, revoked_at TEXT, created_at TEXT NOT NULL);
    CREATE TABLE round (
      id TEXT PRIMARY KEY, discussion_id TEXT NOT NULL REFERENCES discussion(id) ON DELETE CASCADE, n INTEGER NOT NULL,
      state TEXT NOT NULL CHECK (state IN ('active','revealing','revealed','blocked')),
      story_json TEXT, story_attempts INTEGER NOT NULL DEFAULT 0, revealed_at TEXT, created_at TEXT NOT NULL,
      UNIQUE (discussion_id, n));
    CREATE TABLE message (
      id INTEGER PRIMARY KEY, round_id TEXT NOT NULL REFERENCES round(id) ON DELETE CASCADE,
      side TEXT NOT NULL CHECK (side IN ('a','b')), role TEXT NOT NULL CHECK (role IN ('user','assistant')),
      text TEXT NOT NULL, created_at TEXT NOT NULL);
    CREATE INDEX message_round ON message(round_id, side, id);
    CREATE TABLE side_state (
      round_id TEXT NOT NULL REFERENCES round(id) ON DELETE CASCADE, side TEXT NOT NULL CHECK (side IN ('a','b')),
      closing_asked_at TEXT, done_at TEXT, PRIMARY KEY (round_id, side));
    CREATE TABLE case_file (
      round_id TEXT PRIMARY KEY REFERENCES round(id) ON DELETE CASCADE, json TEXT NOT NULL, version INTEGER NOT NULL,
      folded_through_a INTEGER NOT NULL DEFAULT 0, folded_through_b INTEGER NOT NULL DEFAULT 0, updated_at TEXT NOT NULL);
    CREATE TABLE safety_flag (
      id INTEGER PRIMARY KEY, round_id TEXT NOT NULL REFERENCES round(id) ON DELETE CASCADE, side TEXT NOT NULL CHECK (side IN ('a','b')),
      kind TEXT NOT NULL CHECK (kind IN ('crisis','violence','threat','control','fear')), created_at TEXT NOT NULL);
  `),
};
