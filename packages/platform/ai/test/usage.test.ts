import { describe, expect, it } from 'vitest';
import { openDb, runMigrations } from '@cortex/platform-db';
import { aiMigrations, estimateCostUsd, getMonthlyBudgetUsd, monthSpendUsd, recordUsage, setMonthlyBudgetUsd, usageSummary } from '../src';

const fresh = () => { const db = openDb(':memory:'); runMigrations(db, aiMigrations); return db; };
const row = (at: string, cost: number, task = 'reading') => ({
  app: 'aporia', userId: 'u1', task, provider: 'anthropic' as const, model: 'm', inputTokens: 10, outputTokens: 5,
  costUsd: cost, durationMs: 100, outcome: 'ok' as const, createdAt: new Date(at),
});

describe('estimateCostUsd', () => {
  it('uses the table when the model is known', () => {
    expect(estimateCostUsd('m', 1_000_000, 1_000_000, { m: { inputPerMTok: 1, outputPerMTok: 2 } })).toBe(3);
  });
  it('falls back to a conservative price for unknown models', () => {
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
