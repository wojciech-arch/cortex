import type { Migration } from '@cortex/platform-db';

// Same shape as rule and spread authorship: a display-name snapshot beside the user id, both cleared by deleteUserData.
export const m0011: Migration = {
  id: '0011',
  description: 'card author and author display name',
  up: (db) => db.exec('ALTER TABLE card ADD COLUMN updated_by TEXT; ALTER TABLE card ADD COLUMN updated_by_name TEXT;'),
};
