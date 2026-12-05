import type { Migration } from '@cortex/platform-db';
import { ATLAS_CARDS } from '../seed/atlas.pl';

// Migrations run inside a transaction with foreign_keys = ON, where that pragma cannot be switched off. So the tables
// are rebuilt from plain copies under their own names: dropping `card` leaves session_card rows dangling as deferred
// violations, and re-inserting the parent rows into the new `card` resolves them before commit. Renaming a new table
// into place instead would rewrite the session_card reference to the old name.
export const m0004: Migration = {
  id: '0004',
  description: 'atlas deck: arcana and axiom groups, nullable card fields, retire the draft deck',
  up: (db) => {
    db.exec(`
      PRAGMA defer_foreign_keys = ON;
      CREATE TABLE card_copy AS SELECT * FROM card;
      CREATE TABLE card_text_copy AS SELECT * FROM card_text;
      DROP TABLE card_text;
      DROP TABLE card;
      CREATE TABLE card (
        id TEXT PRIMARY KEY,
        "group" TEXT NOT NULL CHECK ("group" IN ('major','water','air','fire','earth','arcana','axiom')),
        number INTEGER, status TEXT NOT NULL CHECK (status IN ('draft','published','retired')), image_path TEXT,
        created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
      INSERT INTO card (id, "group", number, status, image_path, created_at, updated_at)
        SELECT id, "group", number, status, image_path, created_at, updated_at FROM card_copy;
      CREATE TABLE card_text (
        card_id TEXT NOT NULL REFERENCES card(id) ON DELETE CASCADE, locale TEXT NOT NULL,
        name TEXT NOT NULL, subtitle TEXT NOT NULL, archetype TEXT, essence TEXT, potential TEXT, shadow TEXT,
        question TEXT NOT NULL, move TEXT, author_notes TEXT, PRIMARY KEY (card_id, locale));
      INSERT INTO card_text (card_id, locale, name, subtitle, potential, shadow, question, move)
        SELECT card_id, locale, name, subtitle, potential, shadow, question, move FROM card_text_copy;
      DROP TABLE card_copy;
      DROP TABLE card_text_copy;
      UPDATE card SET status = 'retired' WHERE "group" IN ('major','water','air','fire','earth');
    `);
    const now = new Date().toISOString();
    const card = db.prepare(`INSERT INTO card (id, "group", number, status, image_path, created_at, updated_at) VALUES (?, ?, ?, 'published', ?, ?, ?)`);
    const text = db.prepare(`INSERT INTO card_text (card_id, locale, name, subtitle, archetype, essence, potential, shadow, question, move, author_notes)
      VALUES (?, 'pl', ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
    for (const c of ATLAS_CARDS) {
      card.run(c.id, c.group, c.number, `/apps/aporia/cards/${c.id}.svg`, now, now);
      const t = c.pl;
      text.run(c.id, t.keyword, t.tension, t.archetype, t.essence, t.potential, t.shadow, t.question, t.move, t.authorNotes);
    }
    const broken = db.prepare('PRAGMA foreign_key_check').all();
    if (broken.length > 0) {
      throw new Error(`the card rebuild left ${broken.length} rows pointing at missing cards (${JSON.stringify(broken.slice(0, 3))}). Restore the card rows those sessions reference, then re-run.`);
    }
  },
};
