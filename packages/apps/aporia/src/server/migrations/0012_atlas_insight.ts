import type { Migration } from '@cortex/platform-db';

export const m0012: Migration = {
  id: '0012',
  description: 'Atlas insight text and time on the session card',
  up: (db) => db.exec('ALTER TABLE session_card ADD COLUMN atlas_insight TEXT; ALTER TABLE session_card ADD COLUMN atlas_insight_at TEXT;'),
};
