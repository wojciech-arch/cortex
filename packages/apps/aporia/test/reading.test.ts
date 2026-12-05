import { describe, expect, it, vi } from 'vitest';
import type { AppAi, AiRunInput } from '@cortex/platform-ai';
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
const setup = () => {
  const db = freshDb();
  const { id } = createSession(db, { userId: 'u1', locale: 'pl', situation, spreadSlug: 'pojedynczy-wglad' }, T0);
  return { db, id };
};

describe('buildReadingContext', () => {
  it('puts card, position and situation in the system text; situation is the first user message', () => {
    const { db, id } = setup();
    const ctx = buildReadingContext(loadReadingInput(db, 'u1', id, 0));
    expect(ctx.system).toMatch(/Perspektywa/);
    expect(ctx.system).toMatch(/POTENCJAŁ|potential/i);
    expect(ctx.messages[0]).toEqual({ role: 'user', content: situation });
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
});
