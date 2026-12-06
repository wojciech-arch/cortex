import type { Migration } from '@cortex/platform-db';

export const m0009: Migration = {
  id: '0009',
  description: 'rule status: rules are archived and restored, never deleted',
  up: (db) => {
    db.exec(`ALTER TABLE rule ADD COLUMN status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','archived'))`);
  },
};
