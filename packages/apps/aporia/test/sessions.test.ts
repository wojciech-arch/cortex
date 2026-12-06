import { describe, expect, it } from 'vitest';
import {
  SessionError, answerCheckin, closeSession, closeStaleSessions, createSession, deleteSession, deleteUserData,
  dueCheckins, exportJournal, getSessionDetail, listJournal, revealCard, updateCard,
} from '../src/server/sessions';
import { createSpread, setCardStatus, setSlotStatus, setSpreadStatus } from '../src/server/admin';
import { drawableCardIds, getSpreadBySlug } from '../src/server/deck';
import { loadDialogInput } from '../src/server/dialog';
import { freshDb as fullDeckDb, legacyMessage, translateAll, withoutAxioms } from './helpers';

const freshDb = () => withoutAxioms(fullDeckDb());

const T0 = new Date('2026-12-05T10:00:00Z');
const later = (h: number) => new Date(T0.getTime() + h * 3600_000);
const situation = 'Od miesięcy analizuję, czy zmienić pracę, i nie podejmuję decyzji.';
const start = (db: ReturnType<typeof freshDb>, userId = 'u1', at = T0) =>
  createSession(db, { userId, locale: 'pl', situation, spreadSlug: 'pojedynczy-wglad' }, at);
const startRevealed = (db: ReturnType<typeof freshDb>, userId = 'u1') => {
  const s = start(db, userId);
  revealCard(db, userId, s.id, 0, T0);
  return s;
};

describe('createSession', () => {
  it('draws the spread and stores the situation', () => {
    const db = freshDb();
    const { id } = start(db);
    const s = getSessionDetail(db, 'u1', id);
    expect(s).toMatchObject({ status: 'open', situation, dialog: [], dialogTurns: 8, dialogTurnsUsed: 0 });
    expect(s).not.toHaveProperty('turnsPerCard');
    expect(s.cards).toHaveLength(1);
    expect(s.cards[0]).toMatchObject({ rejected: false, revealedAt: null, messages: [] });
    expect(s.cards[0]!.card.name).toBeTruthy();
  });
  it('validates situation length', () => {
    const db = freshDb();
    expect(() => createSession(db, { userId: 'u1', locale: 'pl', situation: 'za krótko', spreadSlug: 'pojedynczy-wglad' }, T0))
      .toThrow(expect.objectContaining({ code: 'situation-length' }));
  });
  it('refuses draft spreads', () => {
    const db = freshDb();
    expect(() => createSession(db, { userId: 'u1', locale: 'pl', situation, spreadSlug: 'slepy-punkt' }, T0)).toThrow(/not available/);
  });
  it('enforces the daily limit per UTC day', () => {
    const db = freshDb();
    for (let i = 0; i < 5; i++) start(db);
    expect(() => start(db)).toThrow(expect.objectContaining({ code: 'daily-limit' }));
    expect(() => start(db, 'u2')).not.toThrow();
    expect(() => start(db, 'u1', new Date('2026-12-06T00:00:01Z'))).not.toThrow();
  });
  it('still hits the daily limit after deleting sessions and starting again', () => {
    const db = freshDb();
    for (let i = 0; i < 5; i++) deleteSession(db, 'u1', start(db).id);
    expect(() => start(db)).toThrow(expect.objectContaining({ code: 'daily-limit' }));
  });
  it('deleteUserData clears only that user\'s session starts', () => {
    const db = freshDb();
    for (let i = 0; i < 5; i++) start(db);
    start(db, 'u2');
    deleteUserData(db, 'u1');
    const starts = (u: string) => db.prepare('SELECT count(*) FROM session_start WHERE user_id = ?').pluck().get(u);
    expect(starts('u1')).toBe(0);
    expect(starts('u2')).toBe(1);
    expect(() => start(db)).not.toThrow();
  });
});

describe('ownership', () => {
  it("other user's session is invisible", () => {
    const db = freshDb();
    const { id } = start(db, 'u1');
    expect(() => getSessionDetail(db, 'u2', id)).toThrow(expect.objectContaining({ code: 'not-found' }));
    expect(() => deleteSession(db, 'u2', id)).toThrow(expect.objectContaining({ code: 'not-found' }));
    expect(listJournal(db, 'u2', 'pl')).toEqual([]);
  });
});

describe('journal and check-ins', () => {
  it('accepting a move schedules a check-in after the configured days', () => {
    const db = freshDb();
    const { id } = startRevealed(db);
    updateCard(db, 'u1', id, 0, { insight: 'Szukam pewności, której nie będzie.', moveAccepted: true }, T0);
    closeSession(db, 'u1', id, T0);
    expect(dueCheckins(db, 'u1', later(71), 'pl')).toEqual([]);
    const due = dueCheckins(db, 'u1', later(72), 'pl');
    expect(due).toHaveLength(1);
    answerCheckin(db, 'u1', id, 0, 'Zrobiłam listę faktów.', later(73));
    expect(dueCheckins(db, 'u1', later(80), 'pl')).toEqual([]);
    const detail = getSessionDetail(db, 'u1', id);
    expect(detail.cards[0]).toMatchObject({ insight: 'Szukam pewności, której nie będzie.', checkinNote: 'Zrobiłam listę faktów.' });
  });
  it('dismissing a check-in stores no note but clears it', () => {
    const db = freshDb();
    const { id } = startRevealed(db);
    updateCard(db, 'u1', id, 0, { moveAccepted: true }, T0);
    answerCheckin(db, 'u1', id, 0, null, later(100));
    expect(dueCheckins(db, 'u1', later(101), 'pl')).toEqual([]);
  });
  it('closes stale open sessions after 24h', () => {
    const db = freshDb();
    const { id } = start(db);
    expect(closeStaleSessions(db, 'u1', later(23))).toBe(0);
    expect(closeStaleSessions(db, 'u1', later(25))).toBe(1);
    expect(getSessionDetail(db, 'u1', id).status).toBe('closed');
  });
  it('closed sessions reject card updates', () => {
    const db = freshDb();
    const { id } = start(db);
    closeSession(db, 'u1', id, T0);
    expect(() => updateCard(db, 'u1', id, 0, { insight: 'x' }, T0)).toThrow(expect.objectContaining({ code: 'closed' }));
  });
  it('journal keeps cards that were unpublished later', () => {
    const db = freshDb();
    const { id } = start(db);
    const cardId = db.prepare('SELECT card_id FROM session_card WHERE session_id = ?').pluck().get(id) as string;
    db.prepare(`UPDATE card SET status = 'draft' WHERE id = ?`).run(cardId);
    expect(listJournal(db, 'u1', 'pl')[0]!.cards).toHaveLength(1);
    expect(getSessionDetail(db, 'u1', id).cards[0]!.card.id).toBe(cardId);
  });
});

describe('export and delete', () => {
  it('exports everything of one user and nothing of others', () => {
    const db = freshDb();
    const a = start(db, 'u1');
    start(db, 'u2');
    legacyMessage(db, a.id, 0, 'user', 'moja odpowiedź', T0);
    const out = exportJournal(db, 'u1');
    expect(out.sessions).toHaveLength(1);
    expect(JSON.stringify(out)).toContain('moja odpowiedź');
  });
  it('deleteUserData removes all rows of the user', () => {
    const db = freshDb();
    const { id } = start(db, 'u1');
    legacyMessage(db, id, 0, 'ai', 'czytanie', T0);
    db.prepare('INSERT INTO dialog_message (session_id, mode, role, body, created_at) VALUES (?, ?, ?, ?, ?)').run(id, 'self', 'ai', 'pytanie', T0.toISOString());
    deleteUserData(db, 'u1');
    for (const t of ['session', 'session_card', 'message', 'dialog_message', 'session_start']) {
      expect(db.prepare(`SELECT count(*) FROM ${t}`).pluck().get()).toBe(0);
    }
  });
});

describe('text limits', () => {
  it('rejects an over-long insight and check-in note with bad-request', () => {
    const db = freshDb();
    const { id } = startRevealed(db);
    expect(() => updateCard(db, 'u1', id, 0, { insight: 'x'.repeat(301) }, T0)).toThrow(expect.objectContaining({ code: 'bad-request' }));
    updateCard(db, 'u1', id, 0, { moveAccepted: true }, T0);
    expect(() => answerCheckin(db, 'u1', id, 0, 'x'.repeat(2001), later(100))).toThrow(expect.objectContaining({ code: 'bad-request' }));
  });
  it('reports bad-position for a missing card and a missing check-in', () => {
    const db = freshDb();
    const { id } = start(db);
    expect(() => updateCard(db, 'u1', id, 5, { insight: 'x' }, T0)).toThrow(expect.objectContaining({ code: 'bad-position' }));
    expect(() => answerCheckin(db, 'u1', id, 0, 'x', T0)).toThrow(expect.objectContaining({ code: 'bad-position' }));
  });
  it("hides another user's check-ins and rejects their answers", () => {
    const db = freshDb();
    const { id } = startRevealed(db, 'u1');
    updateCard(db, 'u1', id, 0, { moveAccepted: true }, T0);
    expect(dueCheckins(db, 'u2', later(100), 'pl')).toEqual([]);
    expect(() => answerCheckin(db, 'u2', id, 0, 'x', later(100))).toThrow(expect.objectContaining({ code: 'not-found' }));
  });
});

describe('fix round', () => {
  const counts = (db: ReturnType<typeof freshDb>, userId: string) => ({
    sessions: db.prepare('SELECT count(*) FROM session WHERE user_id = ?').pluck().get(userId) as number,
    cards: db.prepare('SELECT count(*) FROM session_card WHERE session_id IN (SELECT id FROM session WHERE user_id = ?)').pluck().get(userId) as number,
    messages: db.prepare('SELECT count(*) FROM message WHERE session_id IN (SELECT id FROM session WHERE user_id = ?)').pluck().get(userId) as number,
  });
  it('deleteSession and deleteUserData remove only the owner rows and children', () => {
    const db = freshDb();
    const a = start(db, 'u1');
    const b = start(db, 'u2');
    legacyMessage(db, a.id, 0, 'ai', 'a', T0);
    legacyMessage(db, b.id, 0, 'ai', 'b', T0);
    deleteSession(db, 'u1', a.id);
    expect(counts(db, 'u1')).toEqual({ sessions: 0, cards: 0, messages: 0 });
    expect(counts(db, 'u2')).toEqual({ sessions: 1, cards: 1, messages: 1 });
    const c = start(db, 'u1');
    legacyMessage(db, c.id, 0, 'ai', 'c', T0);
    deleteUserData(db, 'u1');
    expect(counts(db, 'u1')).toEqual({ sessions: 0, cards: 0, messages: 0 });
    expect(counts(db, 'u2')).toEqual({ sessions: 1, cards: 1, messages: 1 });
  });
  it("closeStaleSessions leaves another user's stale session open", () => {
    const db = freshDb();
    start(db, 'u1');
    const other = start(db, 'u2');
    expect(closeStaleSessions(db, 'u1', later(25))).toBe(1);
    expect(getSessionDetail(db, 'u2', other.id).status).toBe('open');
  });
  it('crisis sessions reject card updates', () => {
    const db = freshDb();
    const { id } = start(db);
    closeSession(db, 'u1', id, T0, 'crisis');
    expect(() => updateCard(db, 'u1', id, 0, { insight: 'x' }, T0)).toThrow(expect.objectContaining({ code: 'closed' }));
  });
  it('re-accepting a move does not postpone the check-in', () => {
    const db = freshDb();
    const { id } = startRevealed(db);
    updateCard(db, 'u1', id, 0, { moveAccepted: true }, T0);
    updateCard(db, 'u1', id, 0, { moveAccepted: true }, later(48));
    expect(dueCheckins(db, 'u1', later(72), 'pl')).toHaveLength(1);
  });
  it('un-accepting clears the check-in so re-accepting re-arms a fresh one', () => {
    const db = freshDb();
    const { id } = startRevealed(db);
    updateCard(db, 'u1', id, 0, { moveAccepted: true }, T0);
    answerCheckin(db, 'u1', id, 0, 'note', later(73));
    updateCard(db, 'u1', id, 0, { moveAccepted: false }, later(74));
    expect(getSessionDetail(db, 'u1', id).cards[0]).toMatchObject({ checkinDueAt: null, checkinAt: null, checkinNote: null });
    updateCard(db, 'u1', id, 0, { moveAccepted: true }, later(75));
    expect(dueCheckins(db, 'u1', later(75 + 71), 'pl')).toEqual([]);
    expect(dueCheckins(db, 'u1', later(75 + 72), 'pl')).toHaveLength(1);
  });
  it('answering a check-in twice is rejected', () => {
    const db = freshDb();
    const { id } = startRevealed(db);
    updateCard(db, 'u1', id, 0, { moveAccepted: true }, T0);
    answerCheckin(db, 'u1', id, 0, 'first', later(73));
    expect(() => answerCheckin(db, 'u1', id, 0, 'second', later(74))).toThrow(expect.objectContaining({ code: 'bad-position' }));
    expect(getSessionDetail(db, 'u1', id).cards[0]!.checkinNote).toBe('first');
  });
  it('crisis applies to an already-closed session; closed on a non-open session is a no-op', () => {
    const db = freshDb();
    const { id } = start(db);
    closeSession(db, 'u1', id, T0);
    closeSession(db, 'u1', id, later(1));
    expect(getSessionDetail(db, 'u1', id)).toMatchObject({ status: 'closed', closedAt: T0.toISOString() });
    closeSession(db, 'u1', id, later(2), 'crisis');
    expect(getSessionDetail(db, 'u1', id)).toMatchObject({ status: 'crisis', closedAt: T0.toISOString() });
  });
});

it('SessionError is exported for routes', () => {
  expect(new SessionError('not-found', 'x').code).toBe('not-found');
});

describe('reveal', () => {
  it('records when a card was revealed', () => {
    const db = freshDb();
    const { id } = start(db);
    revealCard(db, 'u1', id, 0, later(1));
    expect(getSessionDetail(db, 'u1', id).cards[0]!.revealedAt).toBe(later(1).toISOString());
  });
  it('reveal is idempotent', () => {
    const db = freshDb();
    const { id } = start(db);
    revealCard(db, 'u1', id, 0, later(1));
    revealCard(db, 'u1', id, 0, later(2));
    expect(getSessionDetail(db, 'u1', id).cards[0]!.revealedAt).toBe(later(1).toISOString());
  });
  it('rejects another user, a missing position and a closed session', () => {
    const db = freshDb();
    const { id } = start(db);
    expect(() => revealCard(db, 'u2', id, 0, T0)).toThrow(expect.objectContaining({ code: 'not-found' }));
    expect(() => revealCard(db, 'u1', id, 3, T0)).toThrow(expect.objectContaining({ code: 'bad-position' }));
    closeSession(db, 'u1', id, T0);
    expect(() => revealCard(db, 'u1', id, 0, T0)).toThrow(expect.objectContaining({ code: 'closed' }));
  });
});

describe('updating a hidden card', () => {
  it.each([
    ['an insight', { insight: 'Za wcześnie.' }],
    ['a rejection', { rejected: true }],
    ['an accepted move', { moveAccepted: true }],
  ])('refuses %s before the card is revealed and stores nothing', (_label, patch) => {
    const db = freshDb();
    const { id } = start(db);
    expect(() => updateCard(db, 'u1', id, 0, patch, T0))
      .toThrow(expect.objectContaining({ code: 'not-revealed', message: 'Odkryj kartę, zanim ją opiszesz.' }));
    expect(getSessionDetail(db, 'u1', id).cards[0]).toMatchObject({ insight: null, rejected: false, moveAccepted: false, checkinDueAt: null });
    revealCard(db, 'u1', id, 0, T0);
    expect(() => updateCard(db, 'u1', id, 0, patch, T0)).not.toThrow();
  });
});

describe('card rejection and moves', () => {
  it('rejected round-trips through updateCard and getSessionDetail', () => {
    const db = freshDb();
    const { id } = startRevealed(db);
    updateCard(db, 'u1', id, 0, { rejected: true }, T0);
    expect(getSessionDetail(db, 'u1', id).cards[0]!.rejected).toBe(true);
    updateCard(db, 'u1', id, 0, { insight: 'Nadal coś w tym jest.' }, T0);
    expect(getSessionDetail(db, 'u1', id).cards[0]).toMatchObject({ rejected: true, insight: 'Nadal coś w tym jest.' });
    updateCard(db, 'u1', id, 0, { rejected: false }, T0);
    expect(getSessionDetail(db, 'u1', id).cards[0]!.rejected).toBe(false);
  });
  it('rejects accepting the move of a card that has none', () => {
    const db = fullDeckDb();
    db.prepare(`UPDATE card SET status = 'draft' WHERE id != 'axiom-czas'`).run();
    const { id } = startRevealed(db);
    expect(() => updateCard(db, 'u1', id, 0, { moveAccepted: true }, T0))
      .toThrow(expect.objectContaining({ code: 'invalid', message: 'This card has no move to accept.' }));
    expect(getSessionDetail(db, 'u1', id).cards[0]).toMatchObject({ moveAccepted: false, checkinDueAt: null });
    expect(() => updateCard(db, 'u1', id, 0, { moveAccepted: false }, T0)).not.toThrow();
  });
});

describe('legacy sessions', () => {
  it('legacy session renders: old per-card messages stay on the card and the dialog is empty', () => {
    const db = freshDb();
    const { id } = start(db);
    legacyMessage(db, id, 0, 'ai', 'Dawne czytanie?', T0);
    legacyMessage(db, id, 0, 'user', 'Dawna odpowiedź.', later(1));
    closeSession(db, 'u1', id, later(2));
    const d = getSessionDetail(db, 'u1', id);
    expect(d.cards[0]!.messages).toEqual([
      { role: 'ai', body: 'Dawne czytanie?', createdAt: T0.toISOString() },
      { role: 'user', body: 'Dawna odpowiedź.', createdAt: later(1).toISOString() },
    ]);
    expect(d).toMatchObject({ dialog: [], dialogTurnsUsed: 0, status: 'closed' });
  });
});

describe('dialog in the session detail', () => {
  it('lists the dialog in order and counts AI turns only', () => {
    const db = freshDb();
    const { id } = start(db);
    const ins = db.prepare('INSERT INTO dialog_message (session_id, mode, role, body, created_at) VALUES (?, ?, ?, ?, ?)');
    ins.run(id, 'self', 'ai', 'Co widzisz?', T0.toISOString());
    ins.run(id, 'confront', 'user', 'Moja interpretacja.', later(1).toISOString());
    ins.run(id, 'confront', 'ai', 'Jakie założenie?', later(1).toISOString());
    const d = getSessionDetail(db, 'u1', id);
    expect(d.dialog).toEqual([
      { mode: 'self', role: 'ai', body: 'Co widzisz?', createdAt: T0.toISOString() },
      { mode: 'confront', role: 'user', body: 'Moja interpretacja.', createdAt: later(1).toISOString() },
      { mode: 'confront', role: 'ai', body: 'Jakie założenie?', createdAt: later(1).toISOString() },
    ]);
    expect(d.dialogTurnsUsed).toBe(2);
    expect(JSON.stringify(exportJournal(db, 'u1'))).toContain('Jakie założenie?');
  });
});

describe('session content language', () => {
  const contentLocale = (db: ReturnType<typeof freshDb>, id: string) => db.prepare('SELECT content_locale FROM session WHERE id = ?').pluck().get(id);
  const startEn = (db: ReturnType<typeof freshDb>) =>
    createSession(db, { userId: 'u1', locale: 'en', situation, spreadSlug: 'pojedynczy-wglad' }, T0);
  it("gives an en user of an all-pl deck the main language, pl", () => {
    const db = freshDb();
    const { id } = startEn(db);
    expect(contentLocale(db, id)).toBe('pl');
    expect(getSessionDetail(db, 'u1', id)).toMatchObject({ locale: 'en', contentLocale: 'pl' });
  });
  it('gives an en user en when the spread and every drawn card are complete in en', () => {
    const db = translateAll(freshDb(), 'en');
    const { id } = startEn(db);
    expect(contentLocale(db, id)).toBe('en');
    expect(getSessionDetail(db, 'u1', id).contentLocale).toBe('en');
  });
  it('falls back to the main language when the drawn card is only partly in en', () => {
    const db = translateAll(freshDb(), 'en');
    db.prepare(`UPDATE card_text SET move = NULL WHERE locale = 'en'`).run();
    expect(contentLocale(db, startEn(db).id)).toBe('pl');
  });
  it('falls back to the main language when the spread is not complete in en', () => {
    const db = translateAll(freshDb(), 'en');
    db.prepare(`DELETE FROM spread_position WHERE locale = 'en'`).run();
    expect(contentLocale(db, startEn(db).id)).toBe('pl');
  });
  it('keeps pl for a pl user even when en is complete', () => {
    const db = translateAll(freshDb(), 'en');
    expect(contentLocale(db, start(db).id)).toBe('pl');
  });
});

describe('spread slots in sessions', () => {
  const A1 = { id: 'a1', name: 'Anna Admin' };
  const startBlindSpot = (db: ReturnType<typeof freshDb>, at: Date) =>
    createSession(db, { userId: 'u1', locale: 'pl', situation, spreadSlug: 'slepy-punkt' }, at);

  it('keeps an archived slot label in the old session; a new session draws one card per active slot, at idx 0 and 2', () => {
    const db = freshDb();
    const spreadId = getSpreadBySlug(db, 'slepy-punkt', 'pl')!.id;
    setSpreadStatus(db, spreadId, 'published', A1, T0);
    const old = startBlindSpot(db, T0);
    const before = getSessionDetail(db, 'u1', old.id);
    const label1 = before.spread.positions.find((p) => p.idx === 1)!.label;
    expect(label1).not.toBe('');
    setSlotStatus(db, spreadId, 1, 'archived', A1, later(1));
    const past = getSessionDetail(db, 'u1', old.id);
    expect(past.spread.positions.find((p) => p.idx === 1)?.label).toBe(label1);
    expect(past.spread).toEqual(before.spread);
    for (const c of past.cards) revealCard(db, 'u1', old.id, c.positionIdx, later(1));
    expect(loadDialogInput(db, 'u1', old.id, 'self').cards.map((c) => c.positionLabel)).toContain(label1);
    const fresh = getSessionDetail(db, 'u1', startBlindSpot(db, later(2)).id);
    expect(fresh.cards.map((c) => c.positionIdx)).toEqual([0, 2]);
    expect(fresh.spread.positions.map((p) => p.idx)).toEqual([0, 2]);
    expect(fresh.spread.cardCount).toBe(2);
  });

  it('deleteUserData clears the spread author fields of that admin only', () => {
    const db = freshDb();
    const mine = createSpread(db, { name: 'Moja', purpose: 'Cel', positions: [{ label: 'L', meaning: 'M' }] }, A1, T0);
    const theirs = createSpread(db, { name: 'Ich', purpose: 'Cel', positions: [{ label: 'L', meaning: 'M' }] }, { id: 'a2', name: 'Bob' }, T0);
    deleteUserData(db, 'a1');
    const author = (id: number) => db.prepare('SELECT updated_at, updated_by, updated_by_name FROM spread WHERE id = ?').get(id);
    expect(author(mine.id)).toEqual({ updated_at: T0.toISOString(), updated_by: null, updated_by_name: null });
    expect(author(theirs.id)).toEqual({ updated_at: T0.toISOString(), updated_by: 'a2', updated_by_name: 'Bob' });
  });

  it('deleteUserData clears the card author fields of that admin only', () => {
    const db = freshDb();
    setCardStatus(db, 'arcana-01', 'draft', A1, T0);
    setCardStatus(db, 'arcana-02', 'draft', { id: 'a2', name: 'Bob' }, T0);
    deleteUserData(db, 'a1');
    const author = (id: string) => db.prepare('SELECT updated_at, updated_by, updated_by_name FROM card WHERE id = ?').get(id);
    expect(author('arcana-01')).toEqual({ updated_at: T0.toISOString(), updated_by: null, updated_by_name: null });
    expect(author('arcana-02')).toEqual({ updated_at: T0.toISOString(), updated_by: 'a2', updated_by_name: 'Bob' });
  });

  it('an archived card still renders in a past session and is not drawn again; a restored card is drawable', () => {
    const db = freshDb();
    const s = start(db);
    const drawn = getSessionDetail(db, 'u1', s.id).cards[0]!.card;
    setCardStatus(db, drawn.id, 'retired', A1, later(1));
    const past = getSessionDetail(db, 'u1', s.id);
    expect(past.cards[0]!.card).toMatchObject({ id: drawn.id, name: drawn.name });
    expect(listJournal(db, 'u1', 'pl').find((j) => j.id === s.id)!.cards[0]!.name).toBe(drawn.name);
    expect(drawableCardIds(db, 'pl')).not.toContain(drawn.id);
    setCardStatus(db, drawn.id, 'published', A1, later(2));
    expect(drawableCardIds(db, 'pl')).toContain(drawn.id);
  });
});
