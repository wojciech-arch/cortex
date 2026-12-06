import { describe, expect, it, vi } from 'vitest';
import { AiError, type AiRunInput, type AppAi } from '@cortex/platform-ai';
import { openDb, runMigrations } from '@cortex/platform-db';
import { ATLAS_INSIGHT_INSTRUCTION, InsightExistsError, atlasInsight, buildAtlasInsightContext, type AtlasInsightInput } from '../src/server/atlas-insight';
import { getCardView } from '../src/server/deck';
import { SAFEGUARDS_BLOCK, composeRulesBlock } from '../src/server/rules';
import { SessionError, closeSession, createSession, getSessionDetail, revealCard, updateCard } from '../src/server/sessions';
import { migrations } from '../src/server/migrations';
import { freshDb } from './helpers';

const T0 = new Date('2026-12-05T10:00:00Z');
const situation = 'Od miesięcy analizuję, czy zmienić pracę, i nie podejmuję decyzji.';
const RULES_BLOCK = composeRulesBlock({ rules: [{ kind: 'principle', title: 'BLOK-ZASAD.', body: 'zasada' }], axioms: [] });

function fakeAi(reply: (input: AiRunInput) => string | 'CRISIS' = () => 'Hipoteza. Pytanie?') {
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

function session(slug = 'pojedynczy-wglad', reveal = true) {
  const db = freshDb();
  if (slug === 'slepy-punkt') db.prepare(`UPDATE spread SET status = 'published' WHERE slug = 'slepy-punkt'`).run();
  const { id } = createSession(db, { userId: 'u1', locale: 'pl', situation, spreadSlug: slug }, T0);
  if (reveal) revealCard(db, 'u1', id, 0, T0);
  return { db, id };
}
const stored = (db: ReturnType<typeof freshDb>, id: string, pos = 0) =>
  db.prepare('SELECT atlas_insight, atlas_insight_at FROM session_card WHERE session_id = ? AND position_idx = ?').get(id, pos);

function input(db: ReturnType<typeof freshDb>, over: Partial<AtlasInsightInput> = {}): AtlasInsightInput {
  return {
    locale: 'pl', situation, spreadName: 'Ślepy punkt', positionLabel: 'Co zakładam', positionMeaning: 'Założenie bez sprawdzania.',
    card: getCardView(db, 'arcana-01', 'pl')!, rejected: false, rulesBlock: RULES_BLOCK, ...over,
  };
}

describe('buildAtlasInsightContext', () => {
  it('opens with the safeguards, contains the instruction last, and sends the situation as the only message', () => {
    const db = freshDb();
    const { preamble, system, messages } = buildAtlasInsightContext(input(db));
    expect(preamble).toBe(SAFEGUARDS_BLOCK);
    expect(system.startsWith(`${RULES_BLOCK}\n`)).toBe(true);
    expect(system.endsWith(ATLAS_INSIGHT_INSTRUCTION)).toBe(true);
    expect(ATLAS_INSIGHT_INSTRUCTION).toBe('Tryb: Wgląd Atlasu. Wyjaśnij, co ta karta w tej pozycji może znaczyć dla opisanej sytuacji — wyłącznie jako hipotezy, nie jako prawdy. Podaj 2–3 wskazówki, jak można ją odczytać. Zakończ 1–2 pytaniami do samodzielnego wglądu. Nie doradzaj, co zrobić, nie przewiduj przyszłości, nie stawiaj diagnoz, nie odwołuj się do ezoteryki ani mocy kart. Najwyżej około 150 słów.');
    expect(messages).toEqual([{ role: 'user', content: situation }]);
  });
  it('holds this card only, with its position and spread name', () => {
    const db = freshDb();
    const { system } = buildAtlasInsightContext(input(db));
    const card = getCardView(db, 'arcana-01', 'pl')!;
    for (const part of [card.name, card.subtitle, card.essence!, card.potential!, card.shadow!, card.question, card.move!, 'Co zakładam', 'Założenie bez sprawdzania.', 'Ślepy punkt']) expect(system).toContain(part);
    expect(system).not.toContain(getCardView(db, 'axiom-czas', 'pl')!.name + ' (');
    expect(system).not.toMatch(/Card 2|null/);
    expect(system).not.toMatch(/WGLĄD ATLASU \(twoja/);
  });
  it('adds the rejected note only for a rejected card', () => {
    const db = freshDb();
    const note = 'Użytkownik uznał, że ta karta nie pasuje; przyjmij to bez dociekania przyczyn.';
    expect(buildAtlasInsightContext(input(db)).system).not.toContain(note);
    expect(buildAtlasInsightContext(input(db, { rejected: true })).system).toContain(note);
  });
  it('refuses a rules block without the safeguards', () => {
    const db = freshDb();
    expect(() => buildAtlasInsightContext(input(db, { rulesBlock: 'BLOK-ZASAD\n- zasada' }))).toThrow(/composeRulesBlock\/loadRulesBlock/);
  });
});

describe('atlasInsight', () => {
  it('stores the reading once, in the content locale, without touching dialog turns, and never sends the user insight', async () => {
    const { db, id } = session();
    updateCard(db, 'u1', id, 0, { insight: 'SEKRET-WGLAD' }, T0);
    const { ai, calls } = fakeAi();
    const r = await atlasInsight(db, ai, 'u1', id, 0, T0);
    expect(r).toEqual({ kind: 'insight', text: 'Hipoteza. Pytanie?' });
    expect(stored(db, id)).toEqual({ atlas_insight: 'Hipoteza. Pytanie?', atlas_insight_at: T0.toISOString() });
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ userId: 'u1', locale: 'pl', promptKey: 'persona', maxOutputTokens: 1200, safetyText: undefined });
    expect(JSON.stringify(calls[0])).not.toContain('SEKRET-WGLAD');
    expect(vi.mocked(ai.run).mock.calls[0]?.[0]).toBe('insight');
    const detail = getSessionDetail(db, 'u1', id);
    expect(detail.dialogTurnsUsed).toBe(0);
    expect(detail.cards[0]?.atlasInsight).toBe('Hipoteza. Pytanie?');
  });
  it('answers insight-exists with the saved text and makes no AI call the second time', async () => {
    const { db, id } = session();
    const { ai } = fakeAi();
    await atlasInsight(db, ai, 'u1', id, 0, T0);
    const err = await atlasInsight(db, ai, 'u1', id, 0, T0).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(InsightExistsError);
    expect(err).toMatchObject({ code: 'insight-exists', text: 'Hipoteza. Pytanie?' });
    expect(ai.run).toHaveBeenCalledTimes(1);
  });
  it.each([
    ['an unrevealed card', () => session('pojedynczy-wglad', false), 0, 'not-revealed'],
    ['an unknown position', () => session(), 5, 'bad-position'],
    ['a closed session', () => { const s = session(); closeSession(s.db, 'u1', s.id, T0); return s; }, 0, 'closed'],
  ])('refuses %s before any AI call', async (_n, make, pos, code) => {
    const { db, id } = make();
    const { ai } = fakeAi();
    await expect(atlasInsight(db, ai, 'u1', id, pos, T0)).rejects.toMatchObject({ code });
    expect(ai.run).not.toHaveBeenCalled();
  });
  it('gives one AI call and one busy for two parallel requests on the same card, and allows another card meanwhile', async () => {
    const { db, id } = session('slepy-punkt');
    revealCard(db, 'u1', id, 1, T0);
    let release: () => void = () => {};
    const gate = new Promise<void>((r) => { release = r; });
    const ai: AppAi = { run: vi.fn(async () => { await gate; return { kind: 'ok' as const, text: 'Odczyt.' }; }) };
    const first = atlasInsight(db, ai, 'u1', id, 0, T0);
    await expect(atlasInsight(db, ai, 'u1', id, 0, T0)).rejects.toMatchObject({ code: 'busy' });
    const other = atlasInsight(db, ai, 'u1', id, 1, T0);
    release();
    expect(await first).toEqual({ kind: 'insight', text: 'Odczyt.' });
    expect(await other).toEqual({ kind: 'insight', text: 'Odczyt.' });
    expect(ai.run).toHaveBeenCalledTimes(2);
  });
  it('closes the session as crisis and stores nothing', async () => {
    const { db, id } = session();
    const { ai } = fakeAi(() => 'CRISIS');
    expect(await atlasInsight(db, ai, 'u1', id, 0, T0)).toEqual({ kind: 'crisis' });
    expect(getSessionDetail(db, 'u1', id).status).toBe('crisis');
    expect(stored(db, id)).toEqual({ atlas_insight: null, atlas_insight_at: null });
  });
  it('stores nothing when the session is closed during the AI call', async () => {
    const { db, id } = session();
    const ai: AppAi = { run: vi.fn(async () => { closeSession(db, 'u1', id, T0); return { kind: 'ok' as const, text: 'Odczyt.' }; }) };
    await expect(atlasInsight(db, ai, 'u1', id, 0, T0)).rejects.toBeInstanceOf(SessionError);
    expect(stored(db, id)).toEqual({ atlas_insight: null, atlas_insight_at: null });
  });
  it('passes an AiError through and frees the card for a retry', async () => {
    const { db, id } = session();
    const failing: AppAi = { run: async () => { throw new AiError('budget', 'AI budget reached'); } };
    await expect(atlasInsight(db, failing, 'u1', id, 0, T0)).rejects.toMatchObject({ code: 'budget' });
    expect(await atlasInsight(db, fakeAi().ai, 'u1', id, 0, T0)).toMatchObject({ kind: 'insight' });
  });
});

describe('migration 0012', () => {
  it('adds both columns as null on existing rows and is idempotent through the runner', () => {
    const db = openDb(':memory:');
    runMigrations(db, migrations.filter((m) => m.id <= '0011'));
    db.prepare(`INSERT INTO session (id, user_id, locale, situation, spread_id, status, created_at)
      VALUES ('s1', 'u1', 'pl', 'x', (SELECT id FROM spread LIMIT 1), 'closed', '2026-12-01T09:00:00.000Z')`).run();
    db.prepare(`INSERT INTO session_card (session_id, position_idx, card_id) VALUES ('s1', 0, 'arcana-01')`).run();
    expect(runMigrations(db, migrations)).toEqual(['0012']);
    expect(db.prepare('SELECT atlas_insight, atlas_insight_at FROM session_card').all()).toEqual([{ atlas_insight: null, atlas_insight_at: null }]);
    expect(runMigrations(db, migrations)).toEqual([]);
  });
});
