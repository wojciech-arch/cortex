import type { Migration } from '@cortex/platform-db';

// Cards of a pre-0005 session that already had a per-card reading count as revealed, so a legacy open session
// only asks the user to reveal the cards they never opened. The old `message` rows stay as read-only history.
export const m0005: Migration = {
  id: '0005',
  description: 'session-level dialog, card rejection and explicit reveal',
  up: (db) => db.exec(`
    ALTER TABLE session_card ADD COLUMN rejected INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE session_card ADD COLUMN revealed_at TEXT;
    CREATE TABLE dialog_message (
      id INTEGER PRIMARY KEY, session_id TEXT NOT NULL REFERENCES session(id) ON DELETE CASCADE,
      mode TEXT NOT NULL CHECK (mode IN ('self','spread','confront','situation')),
      role TEXT NOT NULL CHECK (role IN ('user','ai')), body TEXT NOT NULL, created_at TEXT NOT NULL);
    CREATE INDEX dialog_message_session ON dialog_message(session_id, id);
    UPDATE session_card SET revealed_at = (SELECT created_at FROM session WHERE id = session_card.session_id)
      WHERE EXISTS (SELECT 1 FROM message m WHERE m.session_id = session_card.session_id AND m.position_idx = session_card.position_idx);
    INSERT OR IGNORE INTO settings (key, value) SELECT 'dialog_turns', 8;
  `),
};
