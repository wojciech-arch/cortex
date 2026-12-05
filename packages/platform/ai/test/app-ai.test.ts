import { describe, expect, it, vi } from 'vitest';
import { openDb, runMigrations } from '@cortex/platform-db';
import { parseAppMeta } from '@cortex/platform-core';
import { AiError, SAFETY_CHECK_SYSTEM, SAFETY_RULES, aiMigrations, createAppAi, ensureDefaultPrompts, parseSafetyVerdict, setMonthlyBudgetUsd, recordUsage, type CallModel, type ModelRequest } from '../src';

const meta = parseAppMeta({
  slug: 'aporia', name: { pl: 'A', en: 'A' }, description: { pl: 'd', en: 'd' }, icon: 'i',
  roles: ['admin', 'member'], access: 'link-phrase', aiTasks: { reading: { tier: 'reasoning', description: 'r' } },
});
const log = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
const input = { userId: 'u1', locale: 'pl' as const, system: 'TASK', messages: [{ role: 'user' as const, content: 'hello' }], promptKey: 'persona' };

function setup(callModel: CallModel, extra: { callTimeoutMs?: number; clock?: () => number; env?: Record<string, string> } = {}) {
  const db = openDb(':memory:');
  runMigrations(db, aiMigrations);
  ensureDefaultPrompts(db, 'aporia', { persona: 'PERSONA' });
  const ai = createAppAi({ platformDb: db, meta, callModel, log, now: () => new Date('2026-12-05T10:00:00Z'), ...extra, env: { AI_PROVIDER: 'anthropic', ...extra.env } });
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
  it('reads only the first word, after leading whitespace and punctuation', () => {
    expect(parseSafetyVerdict('\n\n**OK**')).toBe('ok');
    expect(parseSafetyVerdict('"CRISIS" - the writer mentions self-harm')).toBe('crisis');
    expect(parseSafetyVerdict('OK. Nothing indicates danger.')).toBe('ok');
    expect(parseSafetyVerdict('...crisis')).toBe('crisis');
    expect(parseSafetyVerdict('Not OK')).toBeNull();
    expect(parseSafetyVerdict('')).toBeNull();
  });
});

describe('createAppAi.run', () => {
  it('runs safety, then the task with safety rules + persona + task text', async () => {
    const calls: { system: string }[] = [];
    const { ai, db } = setup(async (req) => { calls.push(req); return { text: calls.length === 1 ? 'OK' : 'reply', inputTokens: 1, outputTokens: 1, finishReason: 'stop' }; });
    expect(await ai.run('reading', input)).toEqual({ kind: 'ok', text: 'reply' });
    expect(calls[1]!.system).toMatch(/Never diagnose[\s\S]*PERSONA[\s\S]*TASK[\s\S]*Polish/);
    expect(usage(db)).toEqual([{ task: '_safety', outcome: 'ok' }, { task: 'reading', outcome: 'ok' }]);
  });
  it('returns crisis and never calls the task model', async () => {
    const callModel = vi.fn<CallModel>().mockResolvedValue({ text: 'CRISIS', inputTokens: 1, outputTokens: 1, finishReason: 'stop' });
    const { ai, db } = setup(callModel);
    expect(await ai.run('reading', input)).toEqual({ kind: 'crisis' });
    expect(callModel).toHaveBeenCalledTimes(1);
    expect(usage(db)).toEqual([{ task: '_safety', outcome: 'crisis' }]);
  });
  it('unparseable safety verdict → unavailable, no crisis', async () => {
    const { ai } = setup(async () => ({ text: 'hmm', inputTokens: 1, outputTokens: 1, finishReason: 'stop' }));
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
    const callModel = vi.fn<CallModel>().mockResolvedValue({ text: 'OK', inputTokens: 1, outputTokens: 1, finishReason: 'stop' });
    const { ai } = setup(callModel);
    await expect(ai.run('reading', { ...input, messages: [] })).rejects.toMatchObject({ code: 'unavailable' });
    await expect(ai.run('reading', { ...input, messages: [{ role: 'user', content: '  \n' }] })).rejects.toMatchObject({ code: 'unavailable' });
    expect(callModel).not.toHaveBeenCalled();
  });
  it('sends the classifier the user text wrapped in <message> tags', async () => {
    const msgs: string[] = [];
    const { ai } = setup(async (req) => { msgs.push(req.messages[0]!.content); return { text: 'OK', inputTokens: 1, outputTokens: 1, finishReason: 'stop' }; });
    await ai.run('reading', input);
    expect(msgs[0]).toBe('<message>hello</message>');
  });
  it('gives the safety call room for thinking and the task 4000 output tokens by default', async () => {
    const reqs: ModelRequest[] = [];
    const { ai } = setup(async (req) => { reqs.push(req); return { text: reqs.length === 1 ? 'OK' : 'r', inputTokens: 1, outputTokens: 1, finishReason: 'stop' }; });
    await ai.run('reading', input);
    expect(reqs[0]).toMatchObject({ system: SAFETY_CHECK_SYSTEM, maxOutputTokens: 1024 });
    expect(reqs[1]!.maxOutputTokens).toBe(4000);
  });
  it.each([
    ['empty text', { text: '', finishReason: 'stop' }],
    ['whitespace-only text', { text: ' \n ', finishReason: 'stop' }],
    ['a reply cut off at the output limit', { text: 'Ten tekst urywa się w poł', finishReason: 'length' }],
  ])('treats %s from the task model as unavailable and records billed usage as error', async (_label, reply) => {
    const { ai, db } = setup(async (req) => (req.system === SAFETY_CHECK_SYSTEM
      ? { text: 'OK', inputTokens: 1, outputTokens: 1, finishReason: 'stop' }
      : { ...reply, inputTokens: 100, outputTokens: 600 }));
    const err = await ai.run('reading', input).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(AiError);
    expect(err).toMatchObject({ code: 'unavailable' });
    expect((err as AiError).message).toMatch(/Admin → AI/);
    const rows = db.prepare('SELECT task, outcome, input_tokens AS i, output_tokens AS o, cost_usd AS c FROM ai_usage ORDER BY id').all() as { task: string; outcome: string; i: number; o: number; c: number }[];
    expect(rows.map((r) => [r.task, r.outcome])).toEqual([['_safety', 'ok'], ['reading', 'error']]);
    expect(rows[1]).toMatchObject({ i: 100, o: 600 });
    expect(rows[1]!.c).toBeGreaterThan(0);
  });
  it('treats a safety reply cut off at the output limit as unavailable, never as a verdict', async () => {
    const { ai, db } = setup(async () => ({ text: 'OK', inputTokens: 5, outputTokens: 1024, finishReason: 'length' }));
    await expect(ai.run('reading', input)).rejects.toMatchObject({ code: 'unavailable' });
    expect(usage(db)).toEqual([{ task: '_safety', outcome: 'error' }]);
  });
  it('gives up on a model call that never settles: unavailable with a timeout hint, logged as error', async () => {
    const { ai, db } = setup((req) => (req.system === SAFETY_CHECK_SYSTEM
      ? Promise.resolve({ text: 'OK', inputTokens: 1, outputTokens: 1, finishReason: 'stop' })
      : new Promise(() => {})), { callTimeoutMs: 20 });
    const err = await ai.run('reading', input).catch((e: unknown) => e);
    expect(err).toMatchObject({ code: 'unavailable' });
    expect((err as AiError).message).toMatch(/took too long/);
    expect(usage(db)).toEqual([{ task: '_safety', outcome: 'ok' }, { task: 'reading', outcome: 'error' }]);
  });
  it('keeps a whole turn under the 100 s deadline: safety gets 20 s, the task at most 75 s', async () => {
    const timeouts: (number | undefined)[] = [];
    const { ai } = setup(async (req) => { timeouts.push(req.timeoutMs); return { text: req.system === SAFETY_CHECK_SYSTEM ? 'OK' : 'reply', inputTokens: 1, outputTokens: 1, finishReason: 'stop' }; }, { clock: () => 0 });
    await ai.run('reading', input);
    expect(timeouts).toEqual([20_000, 75_000]);
  });
  it('gives the task only the time left after a slow safety call', async () => {
    let t = 0;
    const timeouts: (number | undefined)[] = [];
    const { ai } = setup(async (req) => {
      timeouts.push(req.timeoutMs);
      if (req.system === SAFETY_CHECK_SYSTEM) { t = 90_000; return { text: 'OK', inputTokens: 1, outputTokens: 1, finishReason: 'stop' }; }
      return { text: 'reply', inputTokens: 1, outputTokens: 1, finishReason: 'stop' };
    }, { clock: () => t });
    await ai.run('reading', input);
    expect(timeouts).toEqual([20_000, 10_000]);
  });
  it('does not start the task when the turn deadline has passed', async () => {
    let t = 0;
    const calls: string[] = [];
    const { ai, db } = setup(async (req) => { calls.push(req.system); t = 99_500; return { text: 'OK', inputTokens: 1, outputTokens: 1, finishReason: 'stop' }; }, { clock: () => t });
    const err = await ai.run('reading', input).catch((e: unknown) => e);
    expect(err).toMatchObject({ code: 'unavailable' });
    expect((err as AiError).message).toMatch(/took too long/);
    expect(calls).toHaveLength(1);
    expect(usage(db)).toEqual([{ task: '_safety', outcome: 'ok' }]);
  });
  it('rejects undeclared tasks', async () => {
    const { ai } = setup(async () => ({ text: 'OK', inputTokens: 1, outputTokens: 1, finishReason: 'stop' }));
    await expect(ai.run('nope', input)).rejects.toMatchObject({ code: 'unknown-task' });
  });
  it('stops when the monthly budget is used up', async () => {
    const { ai, db } = setup(async () => ({ text: 'OK', inputTokens: 1, outputTokens: 1, finishReason: 'stop' }));
    setMonthlyBudgetUsd(db, 'aporia', 1);
    recordUsage(db, { app: 'aporia', userId: 'u', task: 'reading', provider: 'anthropic', model: 'm', inputTokens: 0, outputTokens: 0, costUsd: 1, durationMs: 0, outcome: 'ok', createdAt: new Date('2026-12-02T00:00:00Z') });
    await expect(ai.run('reading', input)).rejects.toMatchObject({ code: 'budget' });
  });
  it('stops one user at the daily call cap before the safety call, without affecting others', async () => {
    const callModel = vi.fn<CallModel>(async (req) => ({ text: req.system === SAFETY_CHECK_SYSTEM ? 'OK' : 'r', inputTokens: 1, outputTokens: 1, finishReason: 'stop' }));
    const { ai } = setup(callModel, { env: { AI_USER_DAILY_CALLS: '2' } });
    await ai.run('reading', input);
    expect(callModel).toHaveBeenCalledTimes(2);
    const err = await ai.run('reading', input).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(AiError);
    expect(err).toMatchObject({ code: 'user-quota' });
    expect((err as AiError).message).toMatch(/AI_USER_DAILY_CALLS/);
    expect(callModel).toHaveBeenCalledTimes(2);
    await expect(ai.run('reading', { ...input, userId: 'u2' })).resolves.toMatchObject({ kind: 'ok' });
  });
  it('counts only today (UTC) toward the daily call cap', async () => {
    const { ai, db } = setup(async () => ({ text: 'OK', inputTokens: 1, outputTokens: 1, finishReason: 'stop' }), { env: { AI_USER_DAILY_CALLS: '1' } });
    recordUsage(db, { app: 'aporia', userId: 'u1', task: 'reading', provider: 'anthropic', model: 'm', inputTokens: 0, outputTokens: 0, costUsd: 0, durationMs: 0, outcome: 'ok', createdAt: new Date('2026-12-04T23:00:00Z') });
    await expect(ai.run('reading', input)).resolves.toMatchObject({ kind: 'ok' });
  });
  it('refuses to start with an invalid AI_USER_DAILY_CALLS', () => {
    expect(() => setup(async () => ({ text: 'OK', inputTokens: 1, outputTokens: 1, finishReason: 'stop' }), { env: { AI_USER_DAILY_CALLS: 'lots' } }))
      .toThrow(/AI_USER_DAILY_CALLS/);
  });
  it('puts the app preamble right after the platform safety rules and before the persona and the task text', async () => {
    const systems: string[] = [];
    const { ai } = setup(async (req) => { systems.push(req.system); return { text: systems.length === 1 ? 'OK' : 'r', inputTokens: 1, outputTokens: 1, finishReason: 'stop' }; });
    await ai.run('reading', { ...input, preamble: 'PREAMBLE' });
    const sys = systems[1]!;
    const order = [SAFETY_RULES, 'PREAMBLE', 'PERSONA', 'TASK'].map((part) => sys.indexOf(part));
    expect(sys.startsWith(SAFETY_RULES)).toBe(true);
    expect(order.every((at) => at >= 0)).toBe(true);
    expect(order).toEqual([...order].sort((a, b) => a - b));
  });
  it('keeps the same order with a promptOverride, as the admin scenario runner sends it', async () => {
    const systems: string[] = [];
    const { ai } = setup(async (req) => { systems.push(req.system); return { text: systems.length === 1 ? 'OK' : 'r', inputTokens: 1, outputTokens: 1, finishReason: 'stop' }; });
    await ai.run('reading', { ...input, preamble: 'PREAMBLE', promptOverride: 'DRAFT' });
    const order = [SAFETY_RULES, 'PREAMBLE', 'DRAFT', 'TASK'].map((part) => systems[1]!.indexOf(part));
    expect(order[0]).toBe(0);
    expect(order).toEqual([...order].sort((a, b) => a - b));
  });
  it('skips the safety call when safetyText is null, since there is nothing new to classify', async () => {
    const reqs: ModelRequest[] = [];
    const { ai, db } = setup(async (req) => { reqs.push(req); return { text: 'reply', inputTokens: 1, outputTokens: 1, finishReason: 'stop' }; });
    expect(await ai.run('reading', { ...input, safetyText: null })).toEqual({ kind: 'ok', text: 'reply' });
    expect(reqs.map((r) => r.system === SAFETY_CHECK_SYSTEM)).toEqual([false]);
    expect(usage(db)).toEqual([{ task: 'reading', outcome: 'ok' }]);
  });
  it('classifies the last user message when safetyText is left out', async () => {
    const reqs: ModelRequest[] = [];
    const { ai } = setup(async (req) => { reqs.push(req); return { text: reqs.length === 1 ? 'OK' : 'r', inputTokens: 1, outputTokens: 1, finishReason: 'stop' }; });
    await ai.run('reading', { ...input, safetyText: undefined });
    expect(reqs[0]).toMatchObject({ system: SAFETY_CHECK_SYSTEM, messages: [{ role: 'user', content: '<message>hello</message>' }] });
    expect(reqs).toHaveLength(2);
  });
  it('uses promptOverride instead of the active persona', async () => {
    const systems: string[] = [];
    const { ai } = setup(async (req) => { systems.push(req.system); return { text: systems.length === 1 ? 'OK' : 'r', inputTokens: 1, outputTokens: 1, finishReason: 'stop' }; });
    await ai.run('reading', { ...input, promptOverride: 'DRAFT' });
    expect(systems[1]).toMatch(/DRAFT/);
    expect(systems[1]).not.toMatch(/PERSONA/);
    expect(systems[1]).toMatch(/Never diagnose/);
  });
});
