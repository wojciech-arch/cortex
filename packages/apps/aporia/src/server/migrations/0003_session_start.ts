import type { Migration } from '@cortex/platform-db';

// Daily-limit ledger: deleting a session must not give a start back, so starts live apart from sessions.
export const m0003: Migration = {
  id: '0003',
  description: 'session_start ledger for the daily session limit',
  up: (db) => db.exec(`
    CREATE TABLE session_start (user_id TEXT NOT NULL, started_at TEXT NOT NULL);
    CREATE INDEX session_start_user ON session_start(user_id, started_at);
    INSERT INTO session_start (user_id, started_at) SELECT user_id, created_at FROM session;
  `),
};
