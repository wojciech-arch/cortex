import type { Migration } from '@cortex/platform-db';

export const m0002: Migration = {
  id: '0002',
  description: 'mark bring-closer questions with the case-file event they asked about',
  up: (db) => db.exec('ALTER TABLE message ADD COLUMN closer_event TEXT'),
};
