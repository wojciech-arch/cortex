import type { Migration } from '@cortex/platform-db';

const counts = (db: Parameters<Migration['up']>[0]) => ({
  spreads: db.prepare('SELECT count(*) FROM spread').pluck().get() as number,
  texts: db.prepare('SELECT count(*) FROM spread_text').pluck().get() as number,
  positions: db.prepare('SELECT count(*) FROM spread_position').pluck().get() as number,
  sessions: db.prepare('SELECT count(*) FROM session').pluck().get() as number,
});

// Copy-and-recreate as in 0004 and 0008. spread_text and spread_position are copied and recreated too: dropping
// `spread` with foreign_keys = ON runs an implicit DELETE that would cascade into them. They are dropped before
// `spread`, so nothing cascades. session keeps referencing spread(id) by name and resolves once the rows are back.
// The counts and the foreign key check run before commit, so any loss rolls the whole migration back.
export const m0010: Migration = {
  id: '0010',
  description: 'spread slots: positions are archived and restored by a stable idx; spreads can be archived and record their author',
  up: (db) => {
    const before = counts(db);
    const cards = db.prepare('SELECT coalesce(sum(card_count), 0) FROM spread').pluck().get() as number;
    db.exec(`
      PRAGMA defer_foreign_keys = ON;
      CREATE TABLE spread_copy AS SELECT * FROM spread;
      CREATE TABLE spread_text_copy AS SELECT * FROM spread_text;
      CREATE TABLE spread_position_copy AS SELECT * FROM spread_position;
      DROP TABLE spread_position;
      DROP TABLE spread_text;
      DROP TABLE spread;
      CREATE TABLE spread (
        id INTEGER PRIMARY KEY, slug TEXT NOT NULL UNIQUE, card_count INTEGER NOT NULL CHECK (card_count BETWEEN 1 AND 10),
        status TEXT NOT NULL CHECK (status IN ('draft','published','archived')), sort INTEGER NOT NULL,
        updated_at TEXT, updated_by TEXT, updated_by_name TEXT);
      INSERT INTO spread (id, slug, card_count, status, sort) SELECT id, slug, card_count, status, sort FROM spread_copy;
      CREATE TABLE spread_text (
        spread_id INTEGER NOT NULL REFERENCES spread(id) ON DELETE CASCADE, locale TEXT NOT NULL,
        name TEXT NOT NULL, purpose TEXT NOT NULL, PRIMARY KEY (spread_id, locale));
      INSERT INTO spread_text (spread_id, locale, name, purpose) SELECT spread_id, locale, name, purpose FROM spread_text_copy;
      CREATE TABLE spread_position (
        spread_id INTEGER NOT NULL REFERENCES spread(id) ON DELETE CASCADE, idx INTEGER NOT NULL, locale TEXT NOT NULL,
        label TEXT NOT NULL, meaning TEXT NOT NULL, PRIMARY KEY (spread_id, idx, locale));
      INSERT INTO spread_position (spread_id, idx, locale, label, meaning) SELECT spread_id, idx, locale, label, meaning FROM spread_position_copy;
      CREATE TABLE spread_slot (
        spread_id INTEGER NOT NULL REFERENCES spread(id), idx INTEGER NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('active','archived')), PRIMARY KEY (spread_id, idx));
      WITH RECURSIVE n(i) AS (SELECT 0 UNION ALL SELECT i + 1 FROM n WHERE i < 9)
        INSERT INTO spread_slot (spread_id, idx, status) SELECT s.id, n.i, 'active' FROM spread s JOIN n ON n.i < s.card_count;
      DROP TABLE spread_copy;
      DROP TABLE spread_text_copy;
      DROP TABLE spread_position_copy;
    `);
    const after = counts(db);
    const slots = db.prepare('SELECT count(*) FROM spread_slot').pluck().get() as number;
    if (JSON.stringify(after) !== JSON.stringify(before) || slots !== cards) {
      throw new Error(`the spread rebuild kept ${JSON.stringify(after)} of ${JSON.stringify(before)} and made ${slots} of ${cards} slots. The migration rolled back and nothing was changed; inspect the spread tables, then re-run.`);
    }
    const broken = db.prepare('PRAGMA foreign_key_check').all();
    if (broken.length > 0) {
      throw new Error(`the spread rebuild left ${broken.length} rows pointing at missing rows (${JSON.stringify(broken.slice(0, 3))}). The migration rolled back and nothing was changed; restore the missing rows, then re-run.`);
    }
  },
};
