import type { Migration } from '@cortex/platform-db';

// Same copy-and-recreate as 0004. Order matters: rule_text is created only after the new `rule` holds every row,
// because dropping a parent with foreign_keys = ON runs an implicit DELETE that would cascade into rule_text.
// The counts are checked before commit, so a short copy rolls the whole migration back instead of losing an edit.
export const m0008: Migration = {
  id: '0008',
  description: 'main content language, rule texts per language and a per-session content language',
  up: (db) => {
    const ruleCount = db.prepare('SELECT count(*) FROM rule').pluck().get() as number;
    db.exec(`
      PRAGMA defer_foreign_keys = ON;
      CREATE TABLE settings_text (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE rule_copy AS SELECT * FROM rule;
      DROP TABLE rule;
      CREATE TABLE rule (
        id TEXT PRIMARY KEY, kind TEXT NOT NULL CHECK (kind IN ('principle','manifest')),
        position INTEGER NOT NULL, updated_at TEXT, updated_by TEXT, updated_by_name TEXT, UNIQUE (kind, position));
      INSERT INTO rule (id, kind, position, updated_at, updated_by, updated_by_name)
        SELECT id, kind, position, updated_at, updated_by, updated_by_name FROM rule_copy;
      CREATE TABLE rule_text (
        rule_id TEXT NOT NULL REFERENCES rule(id) ON DELETE CASCADE, locale TEXT NOT NULL,
        title TEXT NOT NULL, body TEXT NOT NULL, PRIMARY KEY (rule_id, locale));
      INSERT INTO rule_text (rule_id, locale, title, body) SELECT id, 'pl', title, body FROM rule_copy;
      DROP TABLE rule_copy;
      ALTER TABLE session ADD COLUMN content_locale TEXT NOT NULL DEFAULT 'pl';
    `);
    const rules = db.prepare('SELECT count(*) FROM rule').pluck().get() as number;
    const texts = db.prepare(`SELECT count(*) FROM rule_text WHERE locale = 'pl'`).pluck().get() as number;
    if (rules !== ruleCount || texts !== ruleCount) {
      throw new Error(`the rule rebuild kept ${rules} rules and ${texts} texts of ${ruleCount}. The migration rolled back and nothing was changed; inspect the rule table, then re-run.`);
    }
    const broken = db.prepare('PRAGMA foreign_key_check').all();
    if (broken.length > 0) {
      throw new Error(`the rule rebuild left ${broken.length} rows pointing at missing rows (${JSON.stringify(broken.slice(0, 3))}). The migration rolled back and nothing was changed; restore the missing rows, then re-run.`);
    }
  },
};
