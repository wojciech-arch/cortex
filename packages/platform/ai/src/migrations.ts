import type { Migration } from '@cortex/platform-db';

export const aiMigrations: readonly Migration[] = [
  {
    id: 'ai-0001',
    description: 'ai usage, budget, model overrides, prompt versions',
    up: (db) => db.exec(`
      CREATE TABLE ai_usage (
        id INTEGER PRIMARY KEY, app TEXT NOT NULL, user_id TEXT NOT NULL, task TEXT NOT NULL,
        provider TEXT NOT NULL, model TEXT NOT NULL, input_tokens INTEGER NOT NULL, output_tokens INTEGER NOT NULL,
        cost_usd REAL NOT NULL, duration_ms INTEGER NOT NULL, outcome TEXT NOT NULL, created_at TEXT NOT NULL);
      CREATE INDEX ai_usage_app_time ON ai_usage(app, created_at);
      CREATE TABLE ai_budget (app TEXT PRIMARY KEY, monthly_usd REAL NOT NULL, updated_at TEXT NOT NULL);
      CREATE TABLE ai_model_override (
        app TEXT NOT NULL, task TEXT NOT NULL, provider TEXT NOT NULL, model TEXT NOT NULL, updated_at TEXT NOT NULL,
        PRIMARY KEY (app, task));
      CREATE TABLE prompt_version (
        id INTEGER PRIMARY KEY, app TEXT NOT NULL, key TEXT NOT NULL, version INTEGER NOT NULL, body TEXT NOT NULL,
        created_by TEXT NOT NULL, created_at TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 0,
        UNIQUE (app, key, version));
    `),
  },
  {
    id: 'ai-0002',
    description: 'index ai usage by app, user and time for the per-user daily cap',
    up: (db) => db.exec('CREATE INDEX ai_usage_app_user_time ON ai_usage(app, user_id, created_at)'),
  },
];
