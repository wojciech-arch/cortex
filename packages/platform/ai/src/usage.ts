import type { Db } from '@cortex/platform-db';
import type { LlmProvider } from './provider';

export interface UsageRow {
  app: string;
  userId: string;
  task: string;
  provider: LlmProvider;
  model: string;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
  durationMs: number;
  outcome: 'ok' | 'crisis' | 'error';
  createdAt: Date;
}

function monthStartIso(now: Date): string {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString();
}

function dayStartIso(now: Date): string {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())).toISOString();
}

export function recordUsage(db: Db, r: UsageRow): void {
  db.prepare(`INSERT INTO ai_usage (app, user_id, task, provider, model, input_tokens, output_tokens, cost_usd, duration_ms, outcome, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(r.app, r.userId, r.task, r.provider, r.model, r.inputTokens, r.outputTokens, r.costUsd, r.durationMs, r.outcome, r.createdAt.toISOString());
}

export function monthSpendUsd(db: Db, app: string, now: Date): number {
  const v = db.prepare('SELECT COALESCE(SUM(cost_usd), 0) FROM ai_usage WHERE app = ? AND created_at >= ?').pluck().get(app, monthStartIso(now));
  return typeof v === 'number' ? v : 0;
}

export function usageSummary(db: Db, app: string, now: Date): { task: string; calls: number; costUsd: number }[] {
  return db.prepare(`SELECT task, COUNT(*) AS calls, SUM(cost_usd) AS costUsd FROM ai_usage
    WHERE app = ? AND created_at >= ? GROUP BY task ORDER BY task`).all(app, monthStartIso(now)) as { task: string; calls: number; costUsd: number }[];
}

export function getMonthlyBudgetUsd(db: Db, app: string, env: Record<string, string | undefined> = process.env): number {
  const v = db.prepare('SELECT monthly_usd FROM ai_budget WHERE app = ?').pluck().get(app);
  if (typeof v === 'number') return v;
  const fromEnv = Number(env['AI_DEFAULT_MONTHLY_USD'] ?? '20');
  return Number.isFinite(fromEnv) && fromEnv >= 0 ? fromEnv : 20;
}

export function setMonthlyBudgetUsd(db: Db, app: string, usd: number): void {
  if (!Number.isFinite(usd) || usd < 0) throw new Error('Monthly budget must be a number ≥ 0 (USD).');
  db.prepare(`INSERT INTO ai_budget (app, monthly_usd, updated_at) VALUES (?, ?, ?)
    ON CONFLICT (app) DO UPDATE SET monthly_usd = excluded.monthly_usd, updated_at = excluded.updated_at`)
    .run(app, usd, new Date().toISOString());
}

export function userCallsToday(db: Db, app: string, userId: string, now: Date): number {
  const v = db.prepare('SELECT COUNT(*) FROM ai_usage WHERE app = ? AND user_id = ? AND created_at >= ?').pluck().get(app, userId, dayStartIso(now));
  return typeof v === 'number' ? v : 0;
}

const DEFAULT_USER_DAILY_CALLS = 80;

export function getUserDailyCallCap(env: Record<string, string | undefined> = process.env): number {
  const raw = env['AI_USER_DAILY_CALLS'];
  if (raw === undefined) return DEFAULT_USER_DAILY_CALLS;
  if (!/^[1-9][0-9]*$/.test(raw)) {
    throw new Error(`AI_USER_DAILY_CALLS="${raw}" must be a positive whole number of AI calls per user per day. Fix it in .env, or remove it to use the default of ${DEFAULT_USER_DAILY_CALLS}.`);
  }
  return Number(raw);
}
