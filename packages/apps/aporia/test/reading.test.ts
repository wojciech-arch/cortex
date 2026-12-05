import { describe, expect, it, vi } from 'vitest';
import { openDb, runMigrations } from '@cortex/platform-db';
import { SAFETY_CHECK_SYSTEM, aiMigrations, createAppAi, type AppAi, type AiRunInput, type CallModel, type ModelRequest } from '@cortex/platform-ai';
import { META } from '../src/meta';
import { buildReadingContext, loadReadingInput, openReading, replyToCard } from '../src/server/reading';
import { createSession, getSessionDetail, updateCard, answerCheckin, closeSession } from '../src/server/sessions';
import { setSettings } from '../src/server/settings';
import { freshDb } from './helpers';

const T0 = new Date('2026-12-05T10:00:00Z');
const situation = 'Od miesięcy analizuję, czy zmienić pracę, i nie podejmuję decyzji.';

function fakeAi(reply: (input: AiRunInput) => string | 'CRISIS' = () => 'Czy to pasuje?') {
  const calls: AiRunInput[] = [];
  const ai: AppAi = {
    run: vi.fn(async (_task: string, input: AiRunInput) => {
      calls.push(input);
      const r = reply(input);
      return r === 'CRISIS' ? { kind: 'crisis' as const } : { kind: 'ok' as const, text: r };
    }),
  };
  return { ai, calls };
}
function realAi(callModel: CallModel, callTimeoutMs?: number): AppAi {
  const platformDb = openDb(':memory:');
  runMigrations(platformDb, aiMigrations);
  const log = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
  return createAppAi({ platformDb, meta: META, callModel, log, env: { AI_PROVIDER: 'anthropic' }, ...(callTimeoutMs ? { callTimeoutMs } : {}) });
}
const safetyOk = (req: ModelRequest) => req.system === SAFETY_CHECK_SYSTEM;
const setup = () => {
  const db = freshDb();
  const { id } = createSession(db, { userId: 'u1', locale: 'pl', situation, spreadSlug: 'pojedynczy-wglad' }, T0);
  return { db, id };
};

describe('buildReadingContext', () => {
  it('puts card, position and situation in the system text; situation is the first user message', () => {
    const db = freshDb();
    db.prepare(`UPDATE card SET status = 'draft' WHERE "group" = 'axiom'`).run();
    const { id } = createSession(db, { userId: 'u1', locale: 'pl', situation, spreadSlug: 'pojedynczy-wglad' }, T0);
    const ctx = buildReadingContext(loadReadingInput(db, 'u1', id, 0));
    expect(ctx.system).toMatch(/Perspektywa/);
    expect(ctx.system).toMatch(/ESENCJA.*\n.*POTENCJAŁ/);
    expect(ctx.messages[0]).toEqual({ role: 'user', content: situation });
  });
  it('leaves out the parts an axiom does not have', () => {
    const db = freshDb();
    db.prepare(`UPDATE card SET status = 'draft' WHERE id != 'axiom-czas'`).run();
    const { id } = createSession(db, { userId: 'u1', locale: 'pl', situation, spreadSlug: 'pojedynczy-wglad' }, T0);
    const { system } = buildReadingContext(loadReadingInput(db, 'u1', id, 0));
    expect(system).toMatch(/CZAS \(Kwestionuje trwałość\)/);
    expect(system).toMatch(/ESENCJA/);
    expect(system).not.toMatch(/POTENCJAŁ|CIEŃ|RUCH|null/);
  });
  it('never includes journal, insights, check-ins or other sessions', () => {
    const db = freshDb();
    const other = createSession(db, { userId: 'u1', locale: 'pl', situation: 'INNA SESJA o czymś zupełnie innym, długi opis.', spreadSlug: 'pojedynczy-wglad' }, T0);
    updateCard(db, 'u1', other.id, 0, { insight: 'SEKRET-INSIGHT', moveAccepted: true }, T0);
    answerCheckin(db, 'u1', other.id, 0, 'SEKRET-CHECKIN', T0);
    closeSession(db, 'u1', other.id, T0);
    const { id } = createSession(db, { userId: 'u1', locale: 'pl', situation, spreadSlug: 'pojedynczy-wglad' }, T0);
    updateCard(db, 'u1', id, 0, { insight: 'BIEŻĄCY-INSIGHT' }, T0);
    const text = JSON.stringify(buildReadingContext(loadReadingInput(db, 'u1', id, 0)));
    for (const leak of ['INNA SESJA', 'SEKRET-INSIGHT', 'SEKRET-CHECKIN', 'BIEŻĄCY-INSIGHT']) expect(text).not.toContain(leak);
  });
});

describe('dialog', () => {
  it('opening reading counts as turn 1 and is idempotent', async () => {
    const { db, id } = setup();
    const { ai } = fakeAi(() => 'Hipoteza: … Czy to pasuje?');
    expect(await openReading(db, ai, 'u1', id, 0, T0)).toEqual({ kind: 'reply', text: 'Hipoteza: … Czy to pasuje?', aiTurns: 1 });
    expect(await openReading(db, ai, 'u1', id, 0, T0)).toMatchObject({ aiTurns: 1 });
    expect(ai.run).toHaveBeenCalledTimes(1);
  });
  it('passes the persona prompt key and the reading task', async () => {
    const { db, id } = setup();
    const { ai } = fakeAi();
    await openReading(db, ai, 'u1', id, 0, T0);
    expect(ai.run).toHaveBeenCalledWith('reading', expect.objectContaining({ promptKey: 'persona', userId: 'u1', locale: 'pl' }));
  });
  it('rejects the turn after the cap', async () => {
    const { db, id } = setup();
    setSettings(db, { turnsPerCard: 2 });
    const { ai } = fakeAi();
    await openReading(db, ai, 'u1', id, 0, T0);
    await replyToCard(db, ai, 'u1', id, 0, 'Chcę pewności.', T0);
    await expect(replyToCard(db, ai, 'u1', id, 0, 'I jeszcze?', T0)).rejects.toMatchObject({ code: 'turn-limit' });
    expect(getSessionDetail(db, 'u1', id).cards[0]!.aiTurns).toBe(2);
  });
  it('rejects the 7th AI turn with default settings', async () => {
    const { db, id } = setup();
    const { ai } = fakeAi();
    await openReading(db, ai, 'u1', id, 0, T0);
    for (let i = 0; i < 5; i++) await replyToCard(db, ai, 'u1', id, 0, `odpowiedź ${i}`, T0);
    await expect(replyToCard(db, ai, 'u1', id, 0, 'siódma?', T0)).rejects.toMatchObject({ code: 'turn-limit' });
  });
  it('cap holds under concurrent sends', async () => {
    const { db, id } = setup();
    setSettings(db, { turnsPerCard: 2 });
    let release: () => void = () => {};
    const gate = new Promise<void>((r) => { release = r; });
    const ai: AppAi = { run: vi.fn(async () => { await gate; return { kind: 'ok' as const, text: 'r' }; }) };
    const first = openReading(db, { run: async () => ({ kind: 'ok', text: 'open' }) }, 'u1', id, 0, T0);
    await first;
    const a = replyToCard(db, ai, 'u1', id, 0, 'jeden', T0);
    const b = replyToCard(db, ai, 'u1', id, 0, 'dwa', T0);
    release();
    const results = await Promise.allSettled([a, b]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(results.find((r) => r.status === 'rejected')).toMatchObject({ reason: { code: 'busy' } });
    expect(getSessionDetail(db, 'u1', id).cards[0]!.aiTurns).toBe(2);
  });
  it('crisis closes the session', async () => {
    const { db, id } = setup();
    const { ai } = fakeAi((input) => (input.messages.at(-1)?.content.includes('nie chcę żyć') ? 'CRISIS' : 'ok?'));
    await openReading(db, ai, 'u1', id, 0, T0);
    expect(await replyToCard(db, ai, 'u1', id, 0, 'nie chcę żyć', T0)).toEqual({ kind: 'crisis' });
    expect(getSessionDetail(db, 'u1', id).status).toBe('crisis');
    await expect(replyToCard(db, ai, 'u1', id, 0, 'halo', T0)).rejects.toMatchObject({ code: 'closed' });
  });
  it('rejects empty or overlong user messages', async () => {
    const { db, id } = setup();
    const { ai } = fakeAi();
    await openReading(db, ai, 'u1', id, 0, T0);
    await expect(replyToCard(db, ai, 'u1', id, 0, '   ', T0)).rejects.toMatchObject({ code: 'bad-request' });
    await expect(replyToCard(db, ai, 'u1', id, 0, 'x'.repeat(2001), T0)).rejects.toMatchObject({ code: 'bad-request' });
  });

  it('stores nothing and releases the lock when the AI call throws', async () => {
    const { db, id } = setup();
    const { ai: ok } = fakeAi();
    await openReading(db, ok, 'u1', id, 0, T0);
    const failing: AppAi = { run: vi.fn(async () => { throw new Error('provider down'); }) };
    await expect(replyToCard(db, failing, 'u1', id, 0, 'halo', T0)).rejects.toThrow('provider down');
    expect(getSessionDetail(db, 'u1', id).cards[0]!.messages).toHaveLength(1);
    await expect(replyToCard(db, ok, 'u1', id, 0, 'halo', T0)).resolves.toMatchObject({ kind: 'reply', aiTurns: 2 });
    expect(getSessionDetail(db, 'u1', id).cards[0]!.messages).toHaveLength(3);
  });
  it('concurrent opens share one AI call and one result', async () => {
    const { db, id } = setup();
    let release: () => void = () => {};
    const gate = new Promise<void>((r) => { release = r; });
    const ai: AppAi = { run: vi.fn(async () => { await gate; return { kind: 'ok' as const, text: 'jedno' }; }) };
    const a = openReading(db, ai, 'u1', id, 0, T0);
    const b = openReading(db, ai, 'u1', id, 0, T0);
    release();
    expect(await Promise.all([a, b])).toEqual([{ kind: 'reply', text: 'jedno', aiTurns: 1 }, { kind: 'reply', text: 'jedno', aiTurns: 1 }]);
    expect(ai.run).toHaveBeenCalledTimes(1);
  });
  it('a send while another is in flight is busy, not turn-limit', async () => {
    const { db, id } = setup();
    await openReading(db, fakeAi().ai, 'u1', id, 0, T0);
    let release: () => void = () => {};
    const gate = new Promise<void>((r) => { release = r; });
    const slow: AppAi = { run: async () => { await gate; return { kind: 'ok', text: 'r' }; } };
    const a = replyToCard(db, slow, 'u1', id, 0, 'jeden', T0);
    await expect(replyToCard(db, slow, 'u1', id, 0, 'dwa', T0)).rejects.toMatchObject({ code: 'busy' });
    release();
    await a;
  });
  it('crisis on the opening reading closes the session and stores nothing', async () => {
    const { db, id } = setup();
    expect(await openReading(db, fakeAi(() => 'CRISIS').ai, 'u1', id, 0, T0)).toEqual({ kind: 'crisis' });
    const d = getSessionDetail(db, 'u1', id);
    expect(d.status).toBe('crisis');
    expect(d.cards[0]!.messages).toHaveLength(0);
  });
  it('crisis on a reply stores neither the user message nor a reply', async () => {
    const { db, id } = setup();
    await openReading(db, fakeAi().ai, 'u1', id, 0, T0);
    await replyToCard(db, fakeAi(() => 'CRISIS').ai, 'u1', id, 0, 'nie chcę żyć', T0);
    expect(getSessionDetail(db, 'u1', id).cards[0]!.messages).toHaveLength(1);
  });
  it('another user gets not-found everywhere', async () => {
    const { db, id } = setup();
    const { ai } = fakeAi();
    await expect(openReading(db, ai, 'u2', id, 0, T0)).rejects.toMatchObject({ code: 'not-found' });
    await expect(replyToCard(db, ai, 'u2', id, 0, 'hej', T0)).rejects.toMatchObject({ code: 'not-found' });
    expect(() => loadReadingInput(db, 'u2', id, 0)).toThrowError(expect.objectContaining({ code: 'not-found' }));
    expect(ai.run).not.toHaveBeenCalled();
  });
  it('discussedCards lists other positions with AI turns, even opened out of order', async () => {
    const db = freshDb();
    db.prepare(`UPDATE spread SET status = 'published' WHERE slug = 'slepy-punkt'`).run();
    const { id } = createSession(db, { userId: 'u1', locale: 'pl', situation, spreadSlug: 'slepy-punkt' }, T0);
    await openReading(db, fakeAi().ai, 'u1', id, 2, T0);
    const names = getSessionDetail(db, 'u1', id).cards.map((c) => c.card.name);
    expect(loadReadingInput(db, 'u1', id, 0).discussedCards).toEqual([names[2]]);
    expect(loadReadingInput(db, 'u1', id, 2).discussedCards).toEqual([]);
  });
  it('stores nothing when the session is closed during the AI await', async () => {
    const { db, id } = setup();
    await openReading(db, fakeAi().ai, 'u1', id, 0, T0);
    const closing: AppAi = { run: async () => { closeSession(db, 'u1', id, T0); return { kind: 'ok', text: 'późno' }; } };
    await expect(replyToCard(db, closing, 'u1', id, 0, 'halo', T0)).rejects.toMatchObject({ code: 'closed' });
    expect(getSessionDetail(db, 'u1', id).cards[0]!.messages).toHaveLength(1);
  });

  it('asks for up to 4000 output tokens so a thinking model has room to finish the reply', async () => {
    const { db, id } = setup();
    const { ai, calls } = fakeAi();
    await openReading(db, ai, 'u1', id, 0, T0);
    expect(calls[0]!.maxOutputTokens).toBe(4000);
  });
  it.each([
    ['an empty reply', { text: '  ', finishReason: 'stop' }],
    ['a reply cut off at the output limit', { text: 'Ten tekst urywa', finishReason: 'length' }],
  ])('%s from the model stores nothing and spends no turn', async (_label, reply) => {
    const { db, id } = setup();
    await openReading(db, fakeAi().ai, 'u1', id, 0, T0);
    const ai = realAi(async (req) => (safetyOk(req)
      ? { text: 'OK', inputTokens: 1, outputTokens: 1, finishReason: 'stop' }
      : { ...reply, inputTokens: 10, outputTokens: 4000 }));
    await expect(replyToCard(db, ai, 'u1', id, 0, 'halo', T0)).rejects.toMatchObject({ code: 'unavailable' });
    const card = getSessionDetail(db, 'u1', id).cards[0]!;
    expect(card.messages).toHaveLength(1);
    expect(card.aiTurns).toBe(1);
  });
  it('a model call that never settles times out and releases the card lock', async () => {
    const { db, id } = setup();
    await openReading(db, fakeAi().ai, 'u1', id, 0, T0);
    const hung = realAi((req) => (safetyOk(req)
      ? Promise.resolve({ text: 'OK', inputTokens: 1, outputTokens: 1, finishReason: 'stop' })
      : new Promise(() => {})), 20);
    await expect(replyToCard(db, hung, 'u1', id, 0, 'halo', T0)).rejects.toMatchObject({ code: 'unavailable' });
    await expect(replyToCard(db, fakeAi().ai, 'u1', id, 0, 'halo', T0)).resolves.toMatchObject({ kind: 'reply', aiTurns: 2 });
  });
});
