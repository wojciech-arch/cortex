import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { adminApp } from './route-helpers';
import { getAdminCard, listAdminSpreads, majorProgress, saveCard, saveSpreadTexts, setCardStatus, setSpreadStatus, stats } from '../src/server/admin';
import { drawableCardIds, getCardView } from '../src/server/deck';
import { getSettings } from '../src/server/settings';
import { createSession, closeSession } from '../src/server/sessions';
import { freshDb } from './helpers';

const T0 = new Date('2026-12-05T10:00:00Z');
const text = { name: 'Maska', subtitle: 'Tożsamość', potential: 'p', shadow: 's', question: 'q?', move: 'm' };
const admin = { 'x-test-user': 'a1', 'x-test-role': 'admin' };
const member = { 'x-test-user': 'm1', 'x-test-role': 'member' };

describe('cards admin', () => {
  it('counts published Major Arcana toward 22', () => {
    const db = freshDb();
    expect(majorProgress(db)).toEqual({ published: 4, target: 22 });
    saveCard(db, { id: 'maska', group: 'major', number: null, texts: { pl: text } }, T0);
    setCardStatus(db, 'maska', 'published');
    expect(majorProgress(db).published).toBe(5);
  });
  it('new cards start as draft and are not drawable until published', () => {
    const db = freshDb();
    saveCard(db, { id: 'maska', group: 'major', number: null, texts: { pl: text } }, T0);
    expect(drawableCardIds(db, 'pl')).not.toContain('maska');
  });
  it('adds an English text that makes a card drawable in en', () => {
    const db = freshDb();
    saveCard(db, { id: 'architekt', group: 'major', number: null, texts: { pl: getAdminCard(db, 'architekt')!.texts.pl!, en: { ...text, name: 'The Architect' } } }, T0);
    expect(drawableCardIds(db, 'en')).toEqual(['architekt']);
  });
  it('rejects incomplete locale text and bad ids', () => {
    const db = freshDb();
    expect(() => saveCard(db, { id: 'nowa', group: 'major', number: null, texts: { pl: { ...text, move: '' } } }, T0)).toThrow(/move/);
    expect(() => saveCard(db, { id: 'Bad Id', group: 'major', number: null, texts: { pl: text } }, T0)).toThrow(/id/);
  });
  it('cannot publish a card without any complete text', () => {
    const db = freshDb();
    saveCard(db, { id: 'pusta', group: 'air', number: null, texts: {} }, T0);
    expect(() => setCardStatus(db, 'pusta', 'published')).toThrow(/text/);
  });
  it('refuses to publish when stored text has an empty field', () => {
    const db = freshDb();
    saveCard(db, { id: 'pusta', group: 'air', number: null, texts: {} }, T0);
    db.prepare(`INSERT INTO card_text (card_id, locale, name, subtitle, potential, shadow, question, move) VALUES ('pusta', 'pl', 'N', 's', 'p', 'sh', 'q', '  ')`).run();
    expect(() => setCardStatus(db, 'pusta', 'published')).toThrow(/text/);
  });
  it('cannot strip all text from a published card', () => {
    const db = freshDb();
    expect(() => saveCard(db, { id: 'architekt', group: 'major', number: null, texts: {} }, T0)).toThrow(/published/);
  });
  it('unpublishing keeps the card readable for journals', () => {
    const db = freshDb();
    setCardStatus(db, 'architekt', 'draft');
    expect(drawableCardIds(db, 'pl')).not.toContain('architekt');
    expect(getCardView(db, 'architekt', 'pl')?.name).toBeTruthy();
  });
});

describe('spreads admin', () => {
  it('positions must match the card count; publishing needs Polish text', () => {
    const db = freshDb();
    const s = listAdminSpreads(db).find((x) => x.slug === 'slepy-punkt')!;
    expect(() => saveSpreadTexts(db, s.id, 'en', { name: 'Blind spot', purpose: 'p', positions: [{ label: 'a', meaning: 'b' }] })).toThrow(/3 positions/);
    saveSpreadTexts(db, s.id, 'en', { name: 'Blind spot', purpose: 'p', positions: [1, 2, 3].map((i) => ({ label: `l${i}`, meaning: `m${i}` })) });
    setSpreadStatus(db, s.id, 'published');
    expect(listAdminSpreads(db).find((x) => x.id === s.id)!.status).toBe('published');
  });
  it('refuses to publish a spread without complete Polish text', () => {
    const db = freshDb();
    const s = listAdminSpreads(db)[0]!;
    db.prepare('DELETE FROM spread_position WHERE spread_id = ? AND locale = ?').run(s.id, 'pl');
    expect(() => setSpreadStatus(db, s.id, 'published')).toThrow(/Polish/);
  });
});

describe('stats', () => {
  it('reports counts only', () => {
    const db = freshDb();
    const { id } = createSession(db, { userId: 'u1', locale: 'pl', situation: 'Od miesięcy analizuję, czy zmienić pracę.', spreadSlug: 'pojedynczy-wglad' }, T0);
    createSession(db, { userId: 'u2', locale: 'pl', situation: 'Inna sytuacja, wystarczająco długa.', spreadSlug: 'pojedynczy-wglad' }, T0);
    closeSession(db, 'u1', id, T0);
    const s = stats(db, T0);
    expect(s.sessionsByDay).toEqual([{ day: '2026-12-05', count: 2 }]);
    expect(s.completionRate).toBe(0.5);
    expect(JSON.stringify(s)).not.toMatch(/analizuję/);
  });
  it('counts only unanswered accepted check-ins that are due', () => {
    const db = freshDb();
    const { id } = createSession(db, { userId: 'u1', locale: 'pl', situation: 'Od miesięcy analizuję, czy zmienić pracę.', spreadSlug: 'pojedynczy-wglad' }, T0);
    db.prepare('UPDATE session_card SET move_accepted = 1, checkin_due_at = ? WHERE session_id = ?').run('2026-12-04T00:00:00Z', id);
    expect(stats(db, T0).checkinsDue).toBe(1);
    db.prepare('UPDATE session_card SET checkin_note = ?, checkin_at = ? WHERE session_id = ?').run('ok', T0.toISOString(), id);
    expect(stats(db, T0)).toMatchObject({ checkinsDue: 0, checkinsAnswered: 1 });
  });
});

describe('admin routes', () => {
  it('lists cards with Major Arcana progress', async () => {
    const { app } = adminApp();
    const res = await request(app).get('/admin/cards').set(admin).expect(200);
    expect(res.body.major).toEqual({ published: 4, target: 22 });
  });
  it('rejects out-of-range settings with the range message', async () => {
    const { app } = adminApp();
    const res = await request(app).put('/admin/settings').set(admin).send({ turnsPerCard: 11 }).expect(400);
    expect(res.body.message).toMatch(/between 1 and 10/);
  });
  it('updates a partial settings patch', async () => {
    const { app } = adminApp();
    const res = await request(app).put('/admin/settings').set(admin).send({ checkinDays: 7 }).expect(200);
    expect(res.body).toEqual({ sessionsPerDay: 5, turnsPerCard: 6, checkinDays: 7 });
  });
  it('maps admin input problems to 400/404/409, never 500', async () => {
    const { app, db, logs } = adminApp();
    await request(app).get('/admin/cards/nie-ma').set(admin).expect(404);
    await request(app).get('/admin/cards/Bad%20Id').set(admin).expect(400);
    const bad = await request(app).put('/admin/cards/nowa').set(admin).send({ group: 'major', number: null, texts: { pl: { ...text, move: '' } } }).expect(400);
    expect(bad.body.message).toMatch(/move/);
    await request(app).put('/admin/cards/nowa').set(admin).send({ group: 'nope', number: null, texts: {} }).expect(400);
    await request(app).post('/admin/cards/nie-ma/status').set(admin).send({ status: 'published' }).expect(404);
    await request(app).put('/admin/cards/pusta').set(admin).send({ group: 'air', number: null, texts: {} }).expect(200);
    await request(app).post('/admin/cards/pusta/status').set(admin).send({ status: 'published' }).expect(409);
    db.prepare(`INSERT INTO card_text (card_id, locale, name, subtitle, potential, shadow, question, move) VALUES ('pusta', 'pl', 'N', 's', 'p', 'sh', 'q', '')`).run();
    await request(app).post('/admin/cards/pusta/status').set(admin).send({ status: 'published' }).expect(409);
    await request(app).post('/admin/cards/pusta/status').set(admin).send({ status: 'weird' }).expect(400);
    await request(app).put('/admin/spreads/9999/texts/pl').set(admin).send({ name: 'x', purpose: 'p', positions: [{ label: 'a', meaning: 'b' }] }).expect(404);
    await request(app).put('/admin/spreads/1/texts/de').set(admin).send({ name: 'x', purpose: 'p', positions: [] }).expect(400);
    await request(app).put('/admin/spreads/1/texts/en').set(admin).send({ name: 'x', purpose: 'p', positions: [{ label: 'a', meaning: 'b' }, { label: 'a', meaning: 'b' }] }).expect(400);
    await request(app).post('/admin/spreads/9999/status').set(admin).send({ status: 'draft' }).expect(404);
    expect(logs.filter((l) => l.level === 'error')).toEqual([]);
  });
  it('round-trips a card and spread status over HTTP and serves stats', async () => {
    const { app } = adminApp();
    await request(app).put('/admin/cards/maska').set(admin).send({ group: 'major', number: null, texts: { pl: text } }).expect(200);
    await request(app).post('/admin/cards/maska/status').set(admin).send({ status: 'published' }).expect(204);
    const c = await request(app).get('/admin/cards/maska').set(admin).expect(200);
    expect(c.body.status).toBe('published');
    const sp = await request(app).get('/admin/spreads').set(admin).expect(200);
    expect(sp.body.spreads.length).toBeGreaterThan(0);
    const st = await request(app).get('/admin/stats').set(admin).expect(200);
    expect(Object.keys(st.body).sort()).toEqual(['checkinsAnswered', 'checkinsDue', 'completionRate', 'sessionsByDay']);
  });
  it('forbids members on every admin route', async () => {
    const { app } = adminApp();
    await request(app).get('/admin/cards').set(member).expect(403);
    await request(app).get('/admin/stats').set(member).expect(403);
    await request(app).post('/admin/cards/architekt/status').set(member).send({ status: 'draft' }).expect(403);
  });
  it('does not change settings for a member', async () => {
    const { app, db } = adminApp();
    await request(app).put('/admin/settings').set(member).send({ sessionsPerDay: 9 }).expect(403);
    expect(getSettings(db).sessionsPerDay).toBe(5);
  });
  it('requires a signed-in user', async () => {
    const { app } = adminApp();
    await request(app).get('/admin/cards').expect(401);
  });
});
