import { describe, expect, it, vi } from 'vitest';
import { openDb, runMigrations } from '@cortex/platform-db';
import { SAFETY_CHECK_SYSTEM, aiMigrations, createAppAi, type AppAi, type AiRunInput, type CallModel, type ModelRequest } from '@cortex/platform-ai';
import { META } from '../src/meta';
import { buildDialogContext, dialogTurn, loadDialogInput, type DialogContextInput, type DialogMode } from '../src/server/dialog';
import { getCardView } from '../src/server/deck';
import { answerCheckin, closeSession, createSession, getSessionDetail, revealCard, updateCard } from '../src/server/sessions';
import { setSettings } from '../src/server/settings';
import { SAFEGUARDS_BLOCK, composeRulesBlock, loadRulesBlock, updateRule } from '../src/server/rules';
import { freshDb, translateAll } from './helpers';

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
const gated = () => {
  let release: () => void = () => {};
  const gate = new Promise<void>((r) => { release = r; });
  return { gate, release };
};

type Db = ReturnType<typeof freshDb>;
const revealAll = (db: Db, id: string) => {
  for (const c of getSessionDetail(db, 'u1', id).cards) revealCard(db, 'u1', id, c.positionIdx, T0);
};
const single = (reveal = true) => {
  const db = freshDb();
  const { id } = createSession(db, { userId: 'u1', locale: 'pl', situation, spreadSlug: 'pojedynczy-wglad' }, T0);
  if (reveal) revealAll(db, id);
  return { db, id };
};
const triple = (reveal = true) => {
  const db = freshDb();
  db.prepare(`UPDATE spread SET status = 'published' WHERE slug = 'slepy-punkt'`).run();
  const { id } = createSession(db, { userId: 'u1', locale: 'pl', situation, spreadSlug: 'slepy-punkt' }, T0);
  if (reveal) revealAll(db, id);
  return { db, id };
};
const dialogRows = (db: Db, id: string) =>
  db.prepare('SELECT mode, role, body FROM dialog_message WHERE session_id = ? ORDER BY id').all(id) as { mode: DialogMode; role: string; body: string }[];

const MODE_LINES: Record<DialogMode, string> = {
  self: 'Tryb: samodzielna refleksja. Zadawaj wyłącznie pytania, które pomogą użytkownikowi samodzielnie odczytać karty. Nie interpretuj.',
  spread: 'Tryb: analiza rozkładu. Wskaż możliwe związki i napięcia pomiędzy kartami jako hipotezy; dopuść, że nie tworzą jednej narracji.',
  confront: 'Tryb: konfrontacja. Krytycznie przyjrzyj się interpretacji użytkownika; wskaż założenia i alternatywne odczytania.',
  situation: 'Tryb: odniesienie do sytuacji. Wspólnie z użytkownikiem odnieś karty do jego doświadczenia, oddzielając fakty od przypuszczeń.',
};
const REJECTED = 'Użytkownik uznał, że ta karta nie pasuje; przyjmij to bez dociekania przyczyn.';
const RULES_BLOCK = composeRulesBlock({ rules: [{ kind: 'principle', title: 'BLOK-ZASAD.', body: 'zasada' }], axioms: [] });

function contextInput(db: Db, over: Partial<DialogContextInput> = {}): DialogContextInput {
  const arcana = getCardView(db, 'arcana-01', 'pl')!;
  const axiom = getCardView(db, 'axiom-czas', 'pl')!;
  return {
    locale: 'pl', situation, spread: { name: 'Ślepy punkt', cardCount: 2 },
    cards: [
      { positionLabel: 'Co zakładam', positionMeaning: 'Założenie bez sprawdzania.', card: arcana, rejected: false, atlasInsight: null },
      { positionLabel: 'Czego nie widzę', positionMeaning: 'To, co pomijam.', card: axiom, rejected: true, atlasInsight: null },
    ],
    mode: 'self', history: [], turnsLeft: 8, rulesBlock: RULES_BLOCK, ...over,
  };
}

describe('buildDialogContext', () => {
  it('returns the safeguards as the preamble for the platform to place above the persona', () => {
    const db = freshDb();
    expect(buildDialogContext(contextInput(db)).preamble).toBe(SAFEGUARDS_BLOCK);
  });
  it('puts the rules block first in the system text, before the spread, the cards and the mode', () => {
    const db = freshDb();
    const { system } = buildDialogContext(contextInput(db));
    expect(system.startsWith(`${RULES_BLOCK}\n`)).toBe(true);
    expect(system).toContain('- BLOK-ZASAD. zasada');
    expect(system.indexOf('Spread:')).toBeGreaterThan(system.indexOf('- BLOK-ZASAD. zasada'));
  });
  it.each([
    ['a block without the safeguards', 'BLOK-ZASAD\n- zasada'],
    ['an empty block', ''],
    ['a block that only imitates the header', RULES_BLOCK.split('\n')[0] ?? ''],
    ['a block with text before the safeguards', `Najpierw to.\n${RULES_BLOCK}`],
  ])('refuses %s', (_name, rulesBlock) => {
    const db = freshDb();
    expect(() => buildDialogContext(contextInput(db, { rulesBlock }))).toThrow(/composeRulesBlock\/loadRulesBlock/);
  });
  it('lists every card with all its non-null parts and the position it was drawn for', () => {
    const db = freshDb();
    const { system } = buildDialogContext(contextInput(db));
    const arcana = getCardView(db, 'arcana-01', 'pl')!;
    for (const part of [arcana.name, arcana.subtitle, arcana.essence!, arcana.potential!, arcana.shadow!, arcana.question, arcana.move!]) expect(system).toContain(part);
    expect(system).toContain('Co zakładam');
    expect(system).toContain('Założenie bez sprawdzania.');
    expect(system).toMatch(/CZAS \(Kwestionuje trwałość\)/);
    expect(system).toContain('Ślepy punkt');
    expect(system).not.toMatch(/null/);
  });
  it('leaves out the parts an axiom does not have', () => {
    const db = freshDb();
    const axiom = getCardView(db, 'axiom-czas', 'pl')!;
    const { system } = buildDialogContext(contextInput(db, { cards: [{ positionLabel: 'P', positionMeaning: 'm', card: axiom, rejected: false, atlasInsight: null }] }));
    expect(system).toMatch(/ESENCJA/);
    expect(system).not.toMatch(/POTENCJAŁ|CIEŃ|RUCH|null/);
  });
  it('marks a rejected card and only that one', () => {
    const db = freshDb();
    const { system } = buildDialogContext(contextInput(db));
    expect(system.split(REJECTED)).toHaveLength(2);
    expect(system.indexOf(REJECTED)).toBeGreaterThan(system.indexOf('CZAS'));
  });
  it("never includes the user's insights, since the journal is not sent to the AI", () => {
    const { db, id } = triple();
    updateCard(db, 'u1', id, 0, { insight: 'SEKRET-WGLAD' }, T0);
    updateCard(db, 'u1', id, 2, { insight: 'SEKRET-WGLAD-DRUGI' }, T0);
    const { system, messages } = buildDialogContext(loadDialogInput(db, 'u1', id, 'spread'));
    expect(system).not.toContain('SEKRET-WGLAD');
    expect(JSON.stringify(messages)).not.toContain('SEKRET-WGLAD');
    expect(system).not.toMatch(/WGLĄD UŻYTKOWNIKA|user's insight/);
  });
  it.each(Object.entries(MODE_LINES))('ends with the %s mode instruction and then the turns-left line', (mode, line) => {
    const db = freshDb();
    const lines = buildDialogContext(contextInput(db, { mode: mode as DialogMode, turnsLeft: 5 })).system.split('\n');
    expect(lines.at(-2)).toBe(line);
    expect(lines.at(-1)).toBe('You have 5 turns left in this dialog.');
  });
  it('closes the thread on the last turn', () => {
    const db = freshDb();
    expect(buildDialogContext(contextInput(db, { turnsLeft: 1 })).system.split('\n').at(-1))
      .toBe('This is your last turn in this dialog: close the thread gently and invite the user to write their own insight.');
  });
  it('sends the situation first, then the history in order', () => {
    const db = freshDb();
    const history = [
      { mode: 'self' as const, role: 'ai' as const, body: 'Pytanie?', createdAt: T0.toISOString() },
      { mode: 'self' as const, role: 'user' as const, body: 'Odpowiedź.', createdAt: T0.toISOString() },
    ];
    expect(buildDialogContext(contextInput(db, { history })).messages).toEqual([
      { role: 'user', content: situation }, { role: 'assistant', content: 'Pytanie?' }, { role: 'user', content: 'Odpowiedź.' },
    ]);
  });
  it('derives a mode-switch marker between stored rows of different modes and for a new request mode', () => {
    const db = freshDb();
    const at = T0.toISOString();
    const history = [
      { mode: 'self' as const, role: 'ai' as const, body: 'Co widzisz?', createdAt: at },
      { mode: 'confront' as const, role: 'ai' as const, body: 'Jakie założenie?', createdAt: at },
    ];
    expect(buildDialogContext(contextInput(db, { history, mode: 'situation' })).messages).toEqual([
      { role: 'user', content: situation },
      { role: 'assistant', content: 'Co widzisz?' },
      { role: 'user', content: '(Zmieniam tryb na: Konfrontacja)' },
      { role: 'assistant', content: 'Jakie założenie?' },
      { role: 'user', content: '(Zmieniam tryb na: Odniesienie do sytuacji)' },
    ]);
  });
  it('folds a marker into the user message that follows it, so roles keep alternating', () => {
    const db = freshDb();
    const at = T0.toISOString();
    const history = [
      { mode: 'self' as const, role: 'ai' as const, body: 'Co widzisz?', createdAt: at },
      { mode: 'confront' as const, role: 'user' as const, body: 'Moja interpretacja.', createdAt: at },
    ];
    expect(buildDialogContext(contextInput(db, { history, mode: 'confront' })).messages).toEqual([
      { role: 'user', content: situation },
      { role: 'assistant', content: 'Co widzisz?' },
      { role: 'user', content: '(Zmieniam tryb na: Konfrontacja)\n\nMoja interpretacja.' },
    ]);
  });
  it('adds no marker while the mode stays the same', () => {
    const db = freshDb();
    const history = [{ mode: 'spread' as const, role: 'ai' as const, body: 'Hipoteza?', createdAt: T0.toISOString() }];
    expect(JSON.stringify(buildDialogContext(contextInput(db, { history, mode: 'spread' })).messages)).not.toContain('Zmieniam tryb');
  });
  it('never includes the journal, check-ins or other sessions', () => {
    const db = freshDb();
    const other = createSession(db, { userId: 'u1', locale: 'pl', situation: 'INNA SESJA o czymś zupełnie innym, długi opis.', spreadSlug: 'pojedynczy-wglad' }, T0);
    revealCard(db, 'u1', other.id, 0, T0);
    updateCard(db, 'u1', other.id, 0, { insight: 'SEKRET-INSIGHT' }, T0);
    db.prepare('INSERT INTO dialog_message (session_id, mode, role, body, created_at) VALUES (?, ?, ?, ?, ?)').run(other.id, 'self', 'user', 'SEKRET-DIALOG', T0.toISOString());
    db.prepare(`UPDATE session_card SET move_accepted = 1, checkin_due_at = ? WHERE session_id = ?`).run(T0.toISOString(), other.id);
    answerCheckin(db, 'u1', other.id, 0, 'SEKRET-CHECKIN', T0);
    closeSession(db, 'u1', other.id, T0);
    const { id } = createSession(db, { userId: 'u1', locale: 'pl', situation, spreadSlug: 'pojedynczy-wglad' }, T0);
    revealAll(db, id);
    const text = JSON.stringify(buildDialogContext(loadDialogInput(db, 'u1', id, 'self')));
    for (const leak of ['INNA SESJA', 'SEKRET-INSIGHT', 'SEKRET-CHECKIN', 'SEKRET-DIALOG']) expect(text).not.toContain(leak);
  });
});

describe('loadDialogInput', () => {
  it('carries rejection, the spread size and the turns left from the session, and never the insight', () => {
    const { db, id } = triple();
    updateCard(db, 'u1', id, 1, { rejected: true, insight: 'Wgląd dwa' }, T0);
    setSettings(db, { dialogTurns: 3 });
    const input = loadDialogInput(db, 'u1', id, 'spread');
    expect(input.spread).toEqual({ name: 'Ślepy punkt', cardCount: 3 });
    expect(input.cards.map((c) => [c.positionLabel, c.rejected])).toEqual([
      ['Co zakładam', false], ['Czego nie widzę', true], ['Co mogę sprawdzić', false],
    ]);
    expect(JSON.stringify(input)).not.toContain('Wgląd dwa');
    expect(input).toMatchObject({ mode: 'spread', turnsLeft: 3, history: [] });
  });
});

describe('dialogTurn', () => {
  it('opens the dialog in a mode: only the situation goes to the model and only the reply is stored', async () => {
    const { db, id } = single();
    const { ai, calls } = fakeAi(() => 'Co widzisz na tej karcie?');
    expect(await dialogTurn(db, ai, 'u1', id, 'self', null, T0)).toEqual({ kind: 'reply', text: 'Co widzisz na tej karcie?', turnsUsed: 1 });
    expect(calls[0]!.messages).toEqual([{ role: 'user', content: situation }]);
    expect(calls[0]!.system.split('\n').at(-2)).toBe(MODE_LINES.self);
    expect(calls[0]!.system.startsWith(loadRulesBlock(db))).toBe(true);
    expect(dialogRows(db, id)).toEqual([{ mode: 'self', role: 'ai', body: 'Co widzisz na tej karcie?' }]);
  });
  it('sends an edited rule on the very next turn', async () => {
    const { db, id } = single();
    const { ai, calls } = fakeAi();
    await dialogTurn(db, ai, 'u1', id, 'self', null, T0);
    updateRule(db, 'manifest-2', { title: 'NOWY-MANIFEST', body: 'Nowa treść manifestu.' }, 'a1', T0);
    await dialogTurn(db, ai, 'u1', id, 'self', 'Dalej.', T0);
    expect(calls[0]!.system).not.toContain('NOWY-MANIFEST');
    expect(calls[1]!.system).toContain('- NOWY-MANIFEST: Nowa treść manifestu.');
  });
  it('stores the user message and the reply under the mode', async () => {
    const { db, id } = single();
    const { ai, calls } = fakeAi();
    await dialogTurn(db, ai, 'u1', id, 'self', null, T0);
    expect(await dialogTurn(db, ai, 'u1', id, 'self', '  Widzę porządek.  ', T0)).toMatchObject({ kind: 'reply', turnsUsed: 2 });
    expect(calls[1]!.messages.at(-1)).toEqual({ role: 'user', content: 'Widzę porządek.' });
    expect(dialogRows(db, id).map((r) => [r.mode, r.role, r.body])).toEqual([
      ['self', 'ai', 'Czy to pasuje?'], ['self', 'user', 'Widzę porządek.'], ['self', 'ai', 'Czy to pasuje?'],
    ]);
    const d = getSessionDetail(db, 'u1', id);
    expect(d.dialog.map((m) => m.role)).toEqual(['ai', 'user', 'ai']);
    expect(d.dialogTurnsUsed).toBe(2);
  });
  it('a mode switch without text stores only the AI row; the model still sees the marker', async () => {
    const { db, id } = single();
    const { ai, calls } = fakeAi();
    await dialogTurn(db, ai, 'u1', id, 'self', null, T0);
    expect(await dialogTurn(db, ai, 'u1', id, 'confront', null, T0)).toMatchObject({ kind: 'reply', turnsUsed: 2 });
    expect(calls[1]!.messages.at(-1)).toEqual({ role: 'user', content: '(Zmieniam tryb na: Konfrontacja)' });
    expect(calls[1]!.system.split('\n').at(-2)).toBe(MODE_LINES.confront);
    expect(dialogRows(db, id)).toEqual([
      { mode: 'self', role: 'ai', body: 'Czy to pasuje?' }, { mode: 'confront', role: 'ai', body: 'Czy to pasuje?' },
    ]);
    expect(JSON.stringify(dialogRows(db, id))).not.toContain('Zmieniam tryb');
    await dialogTurn(db, ai, 'u1', id, 'confront', 'Nie zgadzam się.', T0);
    expect(calls[2]!.messages.slice(1)).toEqual([
      { role: 'assistant', content: 'Czy to pasuje?' },
      { role: 'user', content: '(Zmieniam tryb na: Konfrontacja)' },
      { role: 'assistant', content: 'Czy to pasuje?' },
      { role: 'user', content: 'Nie zgadzam się.' },
    ]);
    expect(dialogRows(db, id).map((r) => r.role)).toEqual(['ai', 'ai', 'user', 'ai']);
  });
  it('refuses a same-mode turn without text before any AI call', async () => {
    const { db, id } = single();
    const { ai } = fakeAi();
    await dialogTurn(db, ai, 'u1', id, 'self', null, T0);
    await expect(dialogTurn(db, ai, 'u1', id, 'self', null, T0))
      .rejects.toMatchObject({ code: 'same-mode', message: 'Ten tryb jest już aktywny. Napisz wiadomość albo wybierz inny tryb.' });
    expect(ai.run).toHaveBeenCalledTimes(1);
    expect(dialogRows(db, id)).toHaveLength(1);
  });
  it('sends the safeguards as the preamble, so they sit above the admin-editable persona', async () => {
    const { db, id } = single();
    const { ai, calls } = fakeAi();
    await dialogTurn(db, ai, 'u1', id, 'self', null, T0);
    await dialogTurn(db, ai, 'u1', id, 'self', 'Dalej.', T0);
    expect(calls.map((c) => c.preamble)).toEqual([SAFEGUARDS_BLOCK, SAFEGUARDS_BLOCK]);
  });
  it('classifies the situation on the opening turn and the user text on a text turn, but nothing on a bare mode switch', async () => {
    const { db, id } = single();
    const { ai, calls } = fakeAi();
    await dialogTurn(db, ai, 'u1', id, 'self', null, T0);
    await dialogTurn(db, ai, 'u1', id, 'confront', null, T0);
    await dialogTurn(db, ai, 'u1', id, 'confront', 'Nie zgadzam się.', T0);
    await dialogTurn(db, ai, 'u1', id, 'situation', 'A w pracy?', T0);
    expect(calls.map((c) => c.safetyText)).toEqual([undefined, null, undefined, undefined]);
  });
  it('makes no paid safety call on a mode switch, and a crisis in user text still closes the session', async () => {
    const { db, id } = single();
    const safetySeen: string[] = [];
    const ai = realAi(async (req) => {
      if (!safetyOk(req)) return { text: 'Co widzisz?', inputTokens: 1, outputTokens: 1, finishReason: 'stop' };
      const msg = req.messages[0]!.content;
      safetySeen.push(msg);
      return { text: msg.includes('nie chcę żyć') ? 'CRISIS' : 'OK', inputTokens: 1, outputTokens: 1, finishReason: 'stop' };
    });
    await dialogTurn(db, ai, 'u1', id, 'self', null, T0);
    await dialogTurn(db, ai, 'u1', id, 'confront', null, T0);
    expect(safetySeen).toEqual([`<message>${situation}</message>`]);
    expect(await dialogTurn(db, ai, 'u1', id, 'confront', 'nie chcę żyć', T0)).toEqual({ kind: 'crisis' });
    expect(safetySeen).toHaveLength(2);
    expect(getSessionDetail(db, 'u1', id).status).toBe('crisis');
  });
  it('passes the reading task, the persona prompt key and 4000 output tokens', async () => {
    const { db, id } = single();
    const { ai } = fakeAi();
    await dialogTurn(db, ai, 'u1', id, 'situation', null, T0);
    expect(ai.run).toHaveBeenCalledWith('reading', expect.objectContaining({ promptKey: 'persona', userId: 'u1', locale: 'pl', maxOutputTokens: 4000 }));
  });
  it("asks for replies in the session's content language: pl for an en user of an all-pl deck", async () => {
    const db = freshDb();
    const { id } = createSession(db, { userId: 'u1', locale: 'en', situation, spreadSlug: 'pojedynczy-wglad' }, T0);
    revealAll(db, id);
    const { ai } = fakeAi();
    await dialogTurn(db, ai, 'u1', id, 'self', null, T0);
    expect(ai.run).toHaveBeenCalledWith('reading', expect.objectContaining({ locale: 'pl' }));
  });
  it("asks for en replies and sends the en card text when the session's content language is en", async () => {
    const db = translateAll(freshDb(), 'en');
    db.prepare(`UPDATE card_text SET essence = 'EN-ESSENCE ' || card_id WHERE locale = 'en'`).run();
    const { id } = createSession(db, { userId: 'u1', locale: 'en', situation, spreadSlug: 'pojedynczy-wglad' }, T0);
    expect(db.prepare('SELECT content_locale FROM session WHERE id = ?').pluck().get(id)).toBe('en');
    revealAll(db, id);
    const { ai, calls } = fakeAi();
    await dialogTurn(db, ai, 'u1', id, 'self', null, T0);
    expect(ai.run).toHaveBeenCalledWith('reading', expect.objectContaining({ locale: 'en' }));
    expect(calls[0]!.system).toContain('ESENCJA / essence: EN-ESSENCE ');
  });
  it('sends the card text in the content language, not a partial UI translation', async () => {
    const db = freshDb();
    db.prepare(`INSERT INTO card_text (card_id, locale, name, subtitle, question) SELECT card_id, 'en', 'EN-PARTIAL', '', '' FROM card_text WHERE locale = 'pl'`).run();
    const { id } = createSession(db, { userId: 'u1', locale: 'en', situation, spreadSlug: 'pojedynczy-wglad' }, T0);
    revealAll(db, id);
    expect(getSessionDetail(db, 'u1', id).cards[0]!.card.name).toBe('EN-PARTIAL');
    const { ai, calls } = fakeAi();
    await dialogTurn(db, ai, 'u1', id, 'self', null, T0);
    expect(ai.run).toHaveBeenCalledWith('reading', expect.objectContaining({ locale: 'pl' }));
    expect(calls[0]!.system).not.toContain('EN-PARTIAL');
  });
  it('keeps the rules in the main language for an en session, with the safeguards opening the preamble and the system text', async () => {
    const db = translateAll(freshDb(), 'en');
    db.prepare(`UPDATE rule_text SET title = 'EN-RULE.' WHERE rule_id = 'principle-1' AND locale = 'en'`).run();
    const { id } = createSession(db, { userId: 'u1', locale: 'en', situation, spreadSlug: 'pojedynczy-wglad' }, T0);
    revealAll(db, id);
    const { ai, calls } = fakeAi();
    await dialogTurn(db, ai, 'u1', id, 'self', null, T0);
    expect(calls[0]!.locale).toBe('en');
    expect(calls[0]!.preamble).toBe(SAFEGUARDS_BLOCK);
    expect(calls[0]!.system.startsWith(SAFEGUARDS_BLOCK)).toBe(true);
    expect(calls[0]!.system).toContain('- Nie diagnozuje. ');
    expect(calls[0]!.system).not.toContain('EN-RULE.');
  });
  it('rejects a closed session with closed', async () => {
    const { db, id } = single();
    closeSession(db, 'u1', id, T0);
    const { ai } = fakeAi();
    await expect(dialogTurn(db, ai, 'u1', id, 'self', null, T0)).rejects.toMatchObject({ code: 'closed' });
    expect(ai.run).not.toHaveBeenCalled();
  });
  it('rejects a dialog before every card is revealed', async () => {
    const { db, id } = triple(false);
    revealCard(db, 'u1', id, 0, T0);
    revealCard(db, 'u1', id, 1, T0);
    const { ai } = fakeAi();
    await expect(dialogTurn(db, ai, 'u1', id, 'self', null, T0))
      .rejects.toMatchObject({ code: 'not-revealed', message: 'Odkryj wszystkie karty, zanim zaczniesz dialog.' });
    expect(ai.run).not.toHaveBeenCalled();
  });
  it('rejects spread analysis for a single card and allows it for three', async () => {
    const one = single();
    const { ai } = fakeAi();
    await expect(dialogTurn(one.db, ai, 'u1', one.id, 'spread', null, T0))
      .rejects.toMatchObject({ code: 'spread-needs-two', message: 'Analiza rozkładu wymaga co najmniej dwóch kart. Wybierz inny tryb.' });
    expect(ai.run).not.toHaveBeenCalled();
    const three = triple();
    await expect(dialogTurn(three.db, ai, 'u1', three.id, 'spread', null, T0)).resolves.toMatchObject({ kind: 'reply' });
  });
  it('rejects the turn at the cap and stores nothing more', async () => {
    const { db, id } = single();
    setSettings(db, { dialogTurns: 2 });
    const { ai } = fakeAi();
    await dialogTurn(db, ai, 'u1', id, 'self', null, T0);
    await dialogTurn(db, ai, 'u1', id, 'self', 'Chcę pewności.', T0);
    await expect(dialogTurn(db, ai, 'u1', id, 'self', 'I jeszcze?', T0)).rejects.toMatchObject({ code: 'turn-limit' });
    await expect(dialogTurn(db, ai, 'u1', id, 'confront', null, T0)).rejects.toMatchObject({ code: 'turn-limit' });
    expect(ai.run).toHaveBeenCalledTimes(2);
    expect(getSessionDetail(db, 'u1', id).dialogTurnsUsed).toBe(2);
  });
  it('a second call while one is in flight is busy', async () => {
    const { db, id } = single();
    const { gate, release } = gated();
    const slow: AppAi = { run: vi.fn(async () => { await gate; return { kind: 'ok' as const, text: 'r' }; }) };
    const a = dialogTurn(db, slow, 'u1', id, 'self', null, T0);
    await expect(dialogTurn(db, slow, 'u1', id, 'self', 'dwa', T0)).rejects.toMatchObject({ code: 'busy' });
    release();
    await expect(a).resolves.toMatchObject({ kind: 'reply', turnsUsed: 1 });
    expect(slow.run).toHaveBeenCalledTimes(1);
  });
  it('crisis closes the session with crisis and stores nothing', async () => {
    const { db, id } = single();
    await dialogTurn(db, fakeAi().ai, 'u1', id, 'self', null, T0);
    const { ai } = fakeAi((input) => (input.messages.at(-1)?.content.includes('nie chcę żyć') ? 'CRISIS' : 'ok?'));
    expect(await dialogTurn(db, ai, 'u1', id, 'self', 'nie chcę żyć', T0)).toEqual({ kind: 'crisis' });
    expect(getSessionDetail(db, 'u1', id).status).toBe('crisis');
    expect(dialogRows(db, id)).toHaveLength(1);
    await expect(dialogTurn(db, ai, 'u1', id, 'self', 'halo', T0)).rejects.toMatchObject({ code: 'closed' });
  });
  it('crisis on the opening turn closes the session', async () => {
    const { db, id } = single();
    expect(await dialogTurn(db, fakeAi(() => 'CRISIS').ai, 'u1', id, 'self', null, T0)).toEqual({ kind: 'crisis' });
    expect(getSessionDetail(db, 'u1', id)).toMatchObject({ status: 'crisis', dialog: [] });
  });
  it('stores nothing when the session is closed during the AI await', async () => {
    const { db, id } = single();
    const closing: AppAi = { run: async () => { closeSession(db, 'u1', id, T0); return { kind: 'ok', text: 'późno' }; } };
    await expect(dialogTurn(db, closing, 'u1', id, 'self', null, T0)).rejects.toMatchObject({ code: 'closed' });
    expect(dialogRows(db, id)).toEqual([]);
  });
  it('stores nothing when the cap is lowered during the AI await', async () => {
    const { db, id } = single();
    await dialogTurn(db, fakeAi().ai, 'u1', id, 'self', null, T0);
    const lowering: AppAi = { run: async () => { setSettings(db, { dialogTurns: 1 }); return { kind: 'ok', text: 'za dużo' }; } };
    await expect(dialogTurn(db, lowering, 'u1', id, 'self', 'halo', T0)).rejects.toMatchObject({ code: 'turn-limit' });
    expect(dialogRows(db, id)).toHaveLength(1);
  });
  it('stores nothing and releases the lock when the AI call throws', async () => {
    const { db, id } = single();
    const failing: AppAi = { run: vi.fn(async () => { throw new Error('provider down'); }) };
    await expect(dialogTurn(db, failing, 'u1', id, 'self', null, T0)).rejects.toThrow('provider down');
    expect(dialogRows(db, id)).toEqual([]);
    await expect(dialogTurn(db, fakeAi().ai, 'u1', id, 'self', null, T0)).resolves.toMatchObject({ kind: 'reply', turnsUsed: 1 });
  });
  it('rejects empty or overlong text', async () => {
    const { db, id } = single();
    const { ai } = fakeAi();
    await expect(dialogTurn(db, ai, 'u1', id, 'self', '   ', T0)).rejects.toMatchObject({ code: 'bad-request' });
    await expect(dialogTurn(db, ai, 'u1', id, 'self', 'x'.repeat(2001), T0)).rejects.toMatchObject({ code: 'bad-request' });
    expect(ai.run).not.toHaveBeenCalled();
  });
  it('another user gets not-found', async () => {
    const { db, id } = single();
    const { ai } = fakeAi();
    await expect(dialogTurn(db, ai, 'u2', id, 'self', null, T0)).rejects.toMatchObject({ code: 'not-found' });
    expect(() => loadDialogInput(db, 'u2', id, 'self')).toThrowError(expect.objectContaining({ code: 'not-found' }));
    expect(ai.run).not.toHaveBeenCalled();
  });
  it.each([
    ['an empty reply', { text: '  ', finishReason: 'stop' }],
    ['a reply cut off at the output limit', { text: 'Ten tekst urywa', finishReason: 'length' }],
  ])('%s from the model stores nothing and spends no turn', async (_label, reply) => {
    const { db, id } = single();
    const ai = realAi(async (req) => (safetyOk(req)
      ? { text: 'OK', inputTokens: 1, outputTokens: 1, finishReason: 'stop' }
      : { ...reply, inputTokens: 10, outputTokens: 4000 }));
    await expect(dialogTurn(db, ai, 'u1', id, 'self', null, T0)).rejects.toMatchObject({ code: 'unavailable' });
    expect(getSessionDetail(db, 'u1', id)).toMatchObject({ dialog: [], dialogTurnsUsed: 0 });
  });
  it('a model call that never settles times out and releases the session lock', async () => {
    const { db, id } = single();
    const hung = realAi((req) => (safetyOk(req)
      ? Promise.resolve({ text: 'OK', inputTokens: 1, outputTokens: 1, finishReason: 'stop' })
      : new Promise(() => {})), 20);
    await expect(dialogTurn(db, hung, 'u1', id, 'self', null, T0)).rejects.toMatchObject({ code: 'unavailable' });
    await expect(dialogTurn(db, fakeAi().ai, 'u1', id, 'self', null, T0)).resolves.toMatchObject({ kind: 'reply', turnsUsed: 1 });
  });
});

describe('cardLines with an Atlas reading', () => {
  it('includes the saved reading as the guide’s earlier answer, and no such line when null', () => {
    const db = freshDb();
    const arcana = getCardView(db, 'arcana-01', 'pl')!;
    const entry = { positionLabel: 'P', positionMeaning: 'm', card: arcana, rejected: false };
    const withReading = buildDialogContext(contextInput(db, { cards: [{ ...entry, atlasInsight: 'Odczyt Atlasu.' }] })).system;
    expect(withReading).toContain('WGLĄD ATLASU (twoja wcześniejsza odpowiedź) / atlas reading: Odczyt Atlasu.');
    const without = buildDialogContext(contextInput(db, { cards: [{ ...entry, atlasInsight: null }] })).system;
    expect(without).not.toMatch(/WGLĄD ATLASU/);
  });
  it('loads the saved reading from the session into the dialog input', async () => {
    const { db, id } = single();
    db.prepare(`UPDATE session_card SET atlas_insight = 'Zapisany odczyt.' WHERE session_id = ?`).run(id);
    expect(buildDialogContext(loadDialogInput(db, 'u1', id, 'self')).system).toContain('atlas reading: Zapisany odczyt.');
  });
});
