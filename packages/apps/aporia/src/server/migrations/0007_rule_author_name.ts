import type { Migration } from '@cortex/platform-db';

// A display-name snapshot, so the admin UI never has to show a raw user id; cleared with updated_by on account deletion.
export const m0007: Migration = {
  id: '0007',
  description: 'rule author display name',
  up: (db) => db.exec('ALTER TABLE rule ADD COLUMN updated_by_name TEXT;'),
};
