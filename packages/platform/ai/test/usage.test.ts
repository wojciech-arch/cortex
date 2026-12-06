import { describe, expect, it } from 'vitest';
import { openDb, runMigrations } from '@cortex/platform-db';
import { MODEL_PRICES, aiMigrations, estimateCostUsd, getMonthlyBudgetUsd, getUserDailyCallCap, monthSpendUsd, recordUsage, setMonthlyBudgetUsd, userCallsToday, usageSummary } from '../src';

const fresh = () => { const db = openDb(':memory:'); runMigrations(db, aiMigrations); return db; };
const row = (at: string, cost: number, task = 'reading') => ({
  app: 'aporia', userId: 'u1', task, provider: 'anthropic' as const, model: 'm', inputTokens: 10, outputTokens: 5,
  costUsd: cost, durationMs: 100, outcome: 'ok' as const, createdAt: new Date(at),
});

describe('estimateCostUsd', () => {
  it('uses the table when the model is known', () => {
    expect(estimateCostUsd('m', 1_000_000, 1_000_000, { m: { inputPerMTok: 1, outputPerMTok: 2 } })).toBe(3);
  });
  it('prices the default Anthropic models at first-party list prices (USD per million tokens)', () => {
    expect(MODEL_PRICES['claude-opus-5-5']).toEqual({ inputPerMTok: 4, outputPerMTok: 20 });
    expect(MODEL_PRICES['claude-sonnet-5-5']).toEqual({ inputPerMTok: 2, outputPerMTok: 10 });
    expect(MODEL_PRICES['claude-haiku-5-5']).toEqual({ inputPerMTok: 0.1, outputPerMTok: 0.5 });
    expect(estimateCostUsd('claude-opus-5-5', 1_000_000, 1_000_000)).toBe(24);
    expect(estimateCostUsd('claude-haiku-5-5', 2_000_000, 2_000_000)).toBeCloseTo(1.2, 10);
  });
  it('prices the openai default models at their standard list rates', () => {
    expect(MODEL_PRICES['gpt-6.2-astra']).toEqual({ inputPerMTok: 8, outputPerMTok: 40 });
    expect(MODEL_PRICES['gpt-6.2-sol']).toEqual({ inputPerMTok: 2, outputPerMTok: 10 });
    expect(MODEL_PRICES['gpt-6-luna']).toEqual({ inputPerMTok: 0.1, outputPerMTok: 0.5 });
    expect(estimateCostUsd('gpt-6.2-sol', 1_000_000, 1_000_000)).toBe(12);
  });
  it('falls back to a conservative price for unknown models, including Bedrock ids', () => {
    expect(estimateCostUsd('eu.anthropic.claude-opus-4-8', 1_000_000, 0)).toBe(15);
    expect(estimateCostUsd('unknown', 1_000_000, 0, {})).toBe(15);
  });
});

describe('monthly spend', () => {
  it('counts only the current UTC month', () => {
    const db = fresh();
    recordUsage(db, row('2026-11-30T23:59:59Z', 5));
    recordUsage(db, row('2026-12-01T00:00:00Z', 2));
    recordUsage(db, row('2026-12-15T10:00:00Z', 1));
    expect(monthSpendUsd(db, 'aporia', new Date('2026-12-20T00:00:00Z'))).toBe(3);
  });
  it('summarizes by task', () => {
    const db = fresh();
    recordUsage(db, row('2026-12-02T00:00:00Z', 1, 'reading'));
    recordUsage(db, row('2026-12-02T00:00:00Z', 1, '_safety'));
    recordUsage(db, row('2026-12-03T00:00:00Z', 1, 'reading'));
    expect(usageSummary(db, 'aporia', new Date('2026-12-04T00:00:00Z'))).toEqual([
      { task: '_safety', calls: 1, costUsd: 1 },
      { task: 'reading', calls: 2, costUsd: 2 },
    ]);
  });
});

describe('budget', () => {
  it('defaults from env, then uses the stored value', () => {
    const db = fresh();
    expect(getMonthlyBudgetUsd(db, 'aporia', { AI_DEFAULT_MONTHLY_USD: '20' })).toBe(20);
    setMonthlyBudgetUsd(db, 'aporia', 7.5);
    expect(getMonthlyBudgetUsd(db, 'aporia', { AI_DEFAULT_MONTHLY_USD: '20' })).toBe(7.5);
  });
});

describe('per-user daily calls', () => {
  it('counts one user\'s calls in one app since UTC midnight', () => {
    const db = fresh();
    recordUsage(db, row('2026-12-04T23:59:59Z', 0));
    recordUsage(db, row('2026-12-05T00:00:00Z', 0));
    recordUsage(db, { ...row('2026-12-05T08:00:00Z', 0, '_safety'), outcome: 'error' });
    recordUsage(db, { ...row('2026-12-05T08:00:00Z', 0), userId: 'u2' });
    recordUsage(db, { ...row('2026-12-05T08:00:00Z', 0), app: 'other' });
    expect(userCallsToday(db, 'aporia', 'u1', new Date('2026-12-05T23:00:00Z'))).toBe(2);
  });
  it('has an index for the per-user count', () => {
    const db = fresh();
    const cols = db.prepare(`SELECT name FROM pragma_index_info('ai_usage_app_user_time')`).pluck().all();
    expect(cols).toEqual(['app', 'user_id', 'created_at']);
  });
  it('defaults the cap to 80 and reads AI_USER_DAILY_CALLS', () => {
    expect(getUserDailyCallCap({})).toBe(80);
    expect(getUserDailyCallCap({ AI_USER_DAILY_CALLS: '12' })).toBe(12);
  });
  it.each(['0', '-3', '1.5', 'abc', '', ' 7', '1e3'])('rejects AI_USER_DAILY_CALLS=%j with a fix hint', (v) => {
    expect(() => getUserDailyCallCap({ AI_USER_DAILY_CALLS: v })).toThrow(/AI_USER_DAILY_CALLS.*positive whole number.*\.env/);
  });
});
