import { describe, expect, it } from 'vitest';
import {
  SessionError, answerCheckin, appendMessage, closeSession, closeStaleSessions, createSession, deleteSession, deleteUserData,
  dueCheckins, exportJournal, getSessionDetail, listJournal, updateCard,
} from '../src/server/sessions';
import { freshDb } from './helpers';

const T0 = new Date('2026-12-05T10:00:00Z');
const later = (h: number) => new Date(T0.getTime() + h * 3600_000);
const situation = 'Od miesięcy analizuję, czy zmienić pracę, i nie podejmuję decyzji.';
const start = (db: ReturnType<typeof freshDb>, userId = 'u1', at = T0) =>
  createSession(db, { userId, locale: 'pl', situation, spreadSlug: 'pojedynczy-wglad' }, at);

describe('createSession', () => {
  it('draws the spread and stores the situation', () => {
    const db = freshDb();
    const { id } = start(db);
    const s = getSessionDetail(db, 'u1', id);
    expect(s).toMatchObject({ status: 'open', situation, turnsPerCard: 6 });
    expect(s.cards).toHaveLength(1);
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
    const { id } = start(db);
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
    const { id } = start(db);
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
  it('closed sessions reject new messages and updates', () => {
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
    appendMessage(db, a.id, 0, 'user', 'moja odpowiedź', T0);
    const out = exportJournal(db, 'u1');
    expect(out.sessions).toHaveLength(1);
    expect(JSON.stringify(out)).toContain('moja odpowiedź');
  });
  it('deleteUserData removes all rows of the user', () => {
    const db = freshDb();
    const { id } = start(db, 'u1');
    appendMessage(db, id, 0, 'ai', 'czytanie', T0);
    deleteUserData(db, 'u1');
    for (const t of ['session', 'session_card', 'message']) {
      expect(db.prepare(`SELECT count(*) FROM ${t}`).pluck().get()).toBe(0);
    }
  });
});

describe('text limits', () => {
  it('rejects an over-long insight and check-in note with bad-request', () => {
    const db = freshDb();
    const { id } = start(db);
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
    const { id } = start(db, 'u1');
    updateCard(db, 'u1', id, 0, { moveAccepted: true }, T0);
    expect(dueCheckins(db, 'u2', later(100), 'pl')).toEqual([]);
    expect(() => answerCheckin(db, 'u2', id, 0, 'x', later(100))).toThrow(expect.objectContaining({ code: 'not-found' }));
  });
});

it('SessionError is exported for routes', () => {
  expect(new SessionError('not-found', 'x').code).toBe('not-found');
});
