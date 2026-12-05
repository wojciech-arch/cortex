import { describe, expect, it, vi } from 'vitest';
import { openDb, runMigrations } from '@cortex/platform-db';
import { parseAppMeta } from '@cortex/platform-core';
import { AiError, aiMigrations, createAppAi, ensureDefaultPrompts, parseSafetyVerdict, setMonthlyBudgetUsd, recordUsage, type CallModel } from '../src';

const meta = parseAppMeta({
  slug: 'aporia', name: { pl: 'A', en: 'A' }, description: { pl: 'd', en: 'd' }, icon: 'i',
  roles: ['admin', 'member'], access: 'link-phrase', aiTasks: { reading: { tier: 'reasoning', description: 'r' } },
});
const log = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
const input = { userId: 'u1', locale: 'pl' as const, system: 'TASK', messages: [{ role: 'user' as const, content: 'hello' }], promptKey: 'persona' };

function setup(callModel: CallModel) {
  const db = openDb(':memory:');
  runMigrations(db, aiMigrations);
  ensureDefaultPrompts(db, 'aporia', { persona: 'PERSONA' });
  const ai = createAppAi({ platformDb: db, meta, callModel, log, env: { AI_PROVIDER: 'anthropic' }, now: () => new Date('2026-12-05T10:00:00Z') });
  return { db, ai };
}
const usage = (db: ReturnType<typeof openDb>) =>
  db.prepare('SELECT task, outcome FROM ai_usage ORDER BY id').all() as { task: string; outcome: string }[];

describe('parseSafetyVerdict', () => {
  it('reads OK / CRISIS and rejects anything else', () => {
    expect(parseSafetyVerdict(' ok\n')).toBe('ok');
    expect(parseSafetyVerdict('CRISIS.')).toBe('crisis');
    expect(parseSafetyVerdict('maybe')).toBeNull();
  });
});

describe('createAppAi.run', () => {
  it('runs safety, then the task with safety rules + persona + task text', async () => {
    const calls: { system: string }[] = [];
    const { ai, db } = setup(async (req) => { calls.push(req); return { text: calls.length === 1 ? 'OK' : 'reply', inputTokens: 1, outputTokens: 1 }; });
    expect(await ai.run('reading', input)).toEqual({ kind: 'ok', text: 'reply' });
    expect(calls[1]!.system).toMatch(/Never diagnose[\s\S]*PERSONA[\s\S]*TASK[\s\S]*Polish/);
    expect(usage(db)).toEqual([{ task: '_safety', outcome: 'ok' }, { task: 'reading', outcome: 'ok' }]);
  });
  it('returns crisis and never calls the task model', async () => {
    const callModel = vi.fn<CallModel>().mockResolvedValue({ text: 'CRISIS', inputTokens: 1, outputTokens: 1 });
    const { ai, db } = setup(callModel);
    expect(await ai.run('reading', input)).toEqual({ kind: 'crisis' });
    expect(callModel).toHaveBeenCalledTimes(1);
    expect(usage(db)).toEqual([{ task: '_safety', outcome: 'crisis' }]);
  });
  it('unparseable safety verdict → unavailable, no crisis', async () => {
    const { ai } = setup(async () => ({ text: 'hmm', inputTokens: 1, outputTokens: 1 }));
    await expect(ai.run('reading', input)).rejects.toMatchObject({ code: 'unavailable' });
  });
  it('provider failure → unavailable with a fix hint, logged as error', async () => {
    const { ai, db } = setup(async () => { throw new Error('401 invalid key'); });
    const err = await ai.run('reading', input).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(AiError);
    expect((err as AiError).message).toMatch(/Admin → AI/);
    expect(usage(db)).toEqual([{ task: '_safety', outcome: 'error' }]);
  });
  it('never puts the provider message or body in logs or the AiError', async () => {
    log.error.mockClear();
    class FakeApiError extends Error {
      statusCode = 429;
      isRetryable = true;
      requestBodyValues = { messages: [{ content: 'SECRET USER TEXT' }] };
      responseBody = 'echo SECRET USER TEXT';
    }
    const { ai } = setup(async () => { throw new FakeApiError('Text: SECRET USER TEXT'); });
    const err = await ai.run('reading', input).catch((e: unknown) => e);
    const logged = JSON.stringify(log.error.mock.calls);
    expect(logged).not.toContain('SECRET USER TEXT');
    expect((err as AiError).message).not.toContain('SECRET USER TEXT');
    expect(logged).toContain('429');
    expect(logged).toContain('isRetryable');
    expect((err as AiError).message).toMatch(/rate limited/);
  });
  it('maps 401 to an API key hint', async () => {
    const { ai } = setup(async () => { throw Object.assign(new Error('x'), { statusCode: 401 }); });
    await expect(ai.run('reading', input)).rejects.toThrow(/API key in \.env/);
  });
  it('fails closed when there is no user text, without calling the model', async () => {
    const callModel = vi.fn<CallModel>().mockResolvedValue({ text: 'OK', inputTokens: 1, outputTokens: 1 });
    const { ai } = setup(callModel);
    await expect(ai.run('reading', { ...input, messages: [] })).rejects.toMatchObject({ code: 'unavailable' });
    await expect(ai.run('reading', { ...input, messages: [{ role: 'user', content: '  \n' }] })).rejects.toMatchObject({ code: 'unavailable' });
    expect(callModel).not.toHaveBeenCalled();
  });
  it('sends the classifier the user text wrapped in <message> tags', async () => {
    const msgs: string[] = [];
    const { ai } = setup(async (req) => { msgs.push(req.messages[0]!.content); return { text: 'OK', inputTokens: 1, outputTokens: 1 }; });
    await ai.run('reading', input);
    expect(msgs[0]).toBe('<message>hello</message>');
  });
  it('rejects undeclared tasks', async () => {
    const { ai } = setup(async () => ({ text: 'OK', inputTokens: 1, outputTokens: 1 }));
    await expect(ai.run('nope', input)).rejects.toMatchObject({ code: 'unknown-task' });
  });
  it('stops when the monthly budget is used up', async () => {
    const { ai, db } = setup(async () => ({ text: 'OK', inputTokens: 1, outputTokens: 1 }));
    setMonthlyBudgetUsd(db, 'aporia', 1);
    recordUsage(db, { app: 'aporia', userId: 'u', task: 'reading', provider: 'anthropic', model: 'm', inputTokens: 0, outputTokens: 0, costUsd: 1, durationMs: 0, outcome: 'ok', createdAt: new Date('2026-12-02T00:00:00Z') });
    await expect(ai.run('reading', input)).rejects.toMatchObject({ code: 'budget' });
  });
  it('uses promptOverride instead of the active persona', async () => {
    const systems: string[] = [];
    const { ai } = setup(async (req) => { systems.push(req.system); return { text: systems.length === 1 ? 'OK' : 'r', inputTokens: 1, outputTokens: 1 }; });
    await ai.run('reading', { ...input, promptOverride: 'DRAFT' });
    expect(systems[1]).toMatch(/DRAFT/);
    expect(systems[1]).not.toMatch(/PERSONA/);
    expect(systems[1]).toMatch(/Never diagnose/);
  });
});
