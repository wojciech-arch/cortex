import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { adminApp, testApp } from './route-helpers';
import { adminRouter } from '../src/server/admin-routes';
import {
  AdminError, addSlot, createCard, createSpread, listCardSymbols, getAdminCard, listAdminSpreads, deckProgress, saveCard, saveCardText, saveSpreadTexts, setCardStatus, setSlotStatus,
  setSpreadStatus, spreadSlug, stats,
} from '../src/server/admin';
import { drawableCardIds, getCardView, listPublishedSpreads } from '../src/server/deck';
import { getMainLanguage, getSettings, setMainLanguage } from '../src/server/settings';
import { SAFEGUARDS, listRules, setRuleStatus } from '../src/server/rules';
import { createSession, closeSession } from '../src/server/sessions';
import { TranslationError } from '../src/server/translations';
import { existsSync } from 'node:fs';
import { freshDb, translateAll } from './helpers';

const T0 = new Date('2026-12-05T10:00:00Z');
const legacy = { name: 'Maska', subtitle: 'Tożsamość', archetype: null, essence: null, potential: 'p', shadow: 's', question: 'q?', move: 'm', authorNotes: null };
const arcana = { name: 'MASKA', subtitle: 'Rola i twarz', archetype: 'Aktor', essence: 'e', potential: 'p', shadow: 's', question: 'q?', move: 'm', authorNotes: 'źródła' };
const axiom = { name: 'GRANICA', subtitle: 'Kwestionuje nieskończoność', archetype: 'Skończoność', essence: 'e', potential: null, shadow: null, question: 'q?', move: null, authorNotes: null };
const admin = { 'x-test-user': 'a1', 'x-test-role': 'admin' };
const member = { 'x-test-user': 'm1', 'x-test-role': 'member' };

describe('cards admin', () => {
  it('counts published arcana toward 22 and axioms toward 3', () => {
    const db = freshDb();
    expect(deckProgress(db)).toEqual({ arcana: { published: 22, target: 22 }, axioms: { published: 3, target: 3 } });
    setCardStatus(db, 'arcana-05', 'draft', A1, T0);
    setCardStatus(db, 'axiom-czas', 'draft', A1, T0);
    expect(deckProgress(db)).toEqual({ arcana: { published: 21, target: 22 }, axioms: { published: 2, target: 3 } });
  });
  it('shows the archetype and author notes to the admin', () => {
    const db = freshDb();
    const pl = getAdminCard(db, 'arcana-01')!.texts.pl!;
    expect(pl).toMatchObject({ name: 'KONSTRUKCJA', subtitle: 'Porządek i nieprzewidywalność', archetype: 'Architekt' });
    expect(pl.authorNotes).toMatch(/^Lazarus i Folkman/);
    expect(getAdminCard(db, 'architekt')!.status).toBe('retired');
  });
  it('new cards start as draft and are not drawable until published', () => {
    const db = freshDb();
    saveCard(db, { id: 'maska', group: 'arcana', number: 23, texts: { pl: arcana } }, A1, T0);
    expect(drawableCardIds(db, 'pl')).not.toContain('maska');
    setCardStatus(db, 'maska', 'published', A1, T0);
    expect(drawableCardIds(db, 'en')).toContain('maska');
  });
  it('saves an axiom without potential, shadow or move', () => {
    const db = freshDb();
    expect(saveCard(db, { id: 'granica', group: 'axiom', number: null, texts: { pl: axiom } }, A1, T0).texts.pl).toEqual(axiom);
    setCardStatus(db, 'granica', 'published', A1, T0);
    expect(getCardView(db, 'granica', 'pl')).toMatchObject({ name: 'GRANICA', potential: null, move: null });
  });
  it('stores blank optional fields as null and edits the archetype and author notes', () => {
    const db = freshDb();
    const pl = { ...getAdminCard(db, 'arcana-01')!.texts.pl!, archetype: 'Budowniczy', authorNotes: '  ' };
    expect(saveCard(db, { id: 'arcana-01', group: 'arcana', number: 1, texts: { pl } }, A1, T0).texts.pl).toMatchObject({ archetype: 'Budowniczy', authorNotes: null });
  });
  it('refuses to publish a card that is complete only in a translation, naming the main language', () => {
    const db = freshDb();
    saveCard(db, { id: 'maska', group: 'arcana', number: null, texts: { en: { ...arcana, name: 'MASK' } } }, A1, T0);
    const err = (() => { try { setCardStatus(db, 'maska', 'published', A1, T0); } catch (e) { return e; } return null; })();
    expect(err).toBeInstanceOf(TranslationError);
    expect(err).toMatchObject({ code: 'main-incomplete', ids: ['maska'], total: 1, message: expect.stringMatching(/main-language \(pl\)/) });
    expect(getAdminCard(db, 'maska')!.status).toBe('draft');
  });
  it('rejects incomplete locale text and bad ids', () => {
    const db = freshDb();
    expect(() => saveCard(db, { id: 'nowa', group: 'arcana', number: null, texts: { pl: { ...arcana, move: '' } } }, A1, T0)).toThrow(/move/);
    expect(() => saveCard(db, { id: 'nowa', group: 'arcana', number: null, texts: { pl: { ...arcana, essence: null } } }, A1, T0)).toThrow(/essence/);
    expect(() => saveCard(db, { id: 'nowa', group: 'axiom', number: null, texts: { pl: { ...axiom, question: ' ' } } }, A1, T0)).toThrow(/question/);
    expect(() => saveCard(db, { id: 'nowa', group: 'major', number: null, texts: { pl: { ...legacy, shadow: '' } } }, A1, T0)).toThrow(/essence/);
    expect(saveCard(db, { id: 'nowa', group: 'major', number: null, texts: { pl: { ...legacy, essence: 'e', shadow: '' } } }, A1, T0).status).toBe('draft');
    expect(() => saveCard(db, { id: 'Bad Id', group: 'arcana', number: null, texts: { pl: arcana } }, A1, T0)).toThrow(/id/);
    expect(() => saveCard(db, { id: 'nowa', group: 'arcana', number: 100, texts: { pl: arcana } }, A1, T0)).toThrow(/Number/);
  });
  it('restores a retired card only when its main language is complete', () => {
    const db = freshDb();
    expect(() => setCardStatus(db, 'architekt', 'published', A1, T0)).toThrow(TranslationError);
    expect(getAdminCard(db, 'architekt')!.status).toBe('retired');
    db.prepare(`UPDATE card_text SET essence = 'e' WHERE card_id = 'architekt'`).run();
    setCardStatus(db, 'architekt', 'published', A1, T0);
    expect(drawableCardIds(db, 'pl')).toContain('architekt');
  });
  it('does not move a retired card back to draft', () => {
    const db = freshDb();
    expect(adminError(() => setCardStatus(db, 'architekt', 'draft', A1, T0)).code).toBe('precondition');
    expect(getAdminCard(db, 'architekt')!.status).toBe('retired');
  });
  it('cannot publish a card without any complete text', () => {
    const db = freshDb();
    saveCard(db, { id: 'pusta', group: 'air', number: null, texts: {} }, A1, T0);
    expect(() => setCardStatus(db, 'pusta', 'published', A1, T0)).toThrow(/text/);
  });
  it('refuses to publish when stored text has an empty field', () => {
    const db = freshDb();
    saveCard(db, { id: 'pusta', group: 'air', number: null, texts: {} }, A1, T0);
    db.prepare(`INSERT INTO card_text (card_id, locale, name, subtitle, potential, shadow, question, move) VALUES ('pusta', 'pl', 'N', 's', 'p', 'sh', 'q', '  ')`).run();
    expect(() => setCardStatus(db, 'pusta', 'published', A1, T0)).toThrow(/text/);
  });
  it('keeps the stored text of a language the save leaves out', () => {
    const db = freshDb();
    translateAll(db, 'en');
    const saved = saveCard(db, { id: 'arcana-01', group: 'arcana', number: 1, texts: {} }, A1, T0);
    expect(Object.keys(saved.texts).sort()).toEqual(['en', 'pl']);
  });
  it('unpublishing keeps the card readable for journals', () => {
    const db = freshDb();
    setCardStatus(db, 'arcana-01', 'draft', A1, T0);
    expect(drawableCardIds(db, 'pl')).not.toContain('arcana-01');
    expect(getCardView(db, 'arcana-01', 'pl')?.name).toBe('KONSTRUKCJA');
  });
});

const A1 = { id: 'a1', name: 'Anna Admin' };
const T1 = new Date('2026-12-06T10:00:00Z');
const slotTexts = (idx: readonly number[]) => idx.map((i) => ({ idx: i, label: `l${i}`, meaning: `m${i}` }));
const positions = (n: number) => Array.from({ length: n }, (_, i) => ({ label: `Etykieta ${i + 1}`, meaning: `Znaczenie ${i + 1}` }));
const newSpread = { name: 'Dwa lustra', purpose: 'Spojrzenie z dwóch stron', positions: positions(2) };
const spreadOf = (db: ReturnType<typeof freshDb>, id: number) => listAdminSpreads(db).find((x) => x.id === id)!;
const adminError = (fn: () => unknown): AdminError => {
  try { fn(); } catch (err) { if (err instanceof AdminError) return err; throw err; }
  throw new Error('expected an AdminError');
};

describe('spreads admin', () => {
  it('needs one text per active position; publishing records the author', () => {
    const db = freshDb();
    const s = listAdminSpreads(db).find((x) => x.slug === 'slepy-punkt')!;
    expect(() => saveSpreadTexts(db, s.id, 'en', { name: 'Blind spot', purpose: 'p', positions: slotTexts([0]) }, A1, T0)).toThrow(/3 active positions/);
    expect(() => saveSpreadTexts(db, s.id, 'en', { name: 'Blind spot', purpose: 'p', positions: slotTexts([0, 1, 7]) }, A1, T0)).toThrow(/3 active positions/);
    saveSpreadTexts(db, s.id, 'en', { name: 'Blind spot', purpose: 'p', positions: slotTexts([0, 1, 2]) }, A1, T0);
    setSpreadStatus(db, s.id, 'published', A1, T1);
    expect(spreadOf(db, s.id)).toMatchObject({ status: 'published', updatedAt: T1.toISOString(), updatedBy: 'a1', updatedByName: 'Anna Admin' });
  });
  it('refuses to publish a spread without complete main-language text, in English with the remedy', () => {
    const db = freshDb();
    const s = listAdminSpreads(db)[0]!;
    db.prepare('DELETE FROM spread_position WHERE spread_id = ? AND locale = ?').run(s.id, 'pl');
    expect(() => setSpreadStatus(db, s.id, 'published', A1, T0)).toThrow(/Complete the main-language \(pl\) name, purpose and every active position/);
  });
  it('requires a purpose in the main language too', () => {
    const db = freshDb();
    const s = listAdminSpreads(db).find((x) => x.slug === 'slepy-punkt')!;
    const err = adminError(() => saveSpreadTexts(db, s.id, 'pl', { name: 'Ślepy punkt', purpose: ' ', positions: slotTexts([0, 1, 2]) }, A1, T0));
    expect(err.code).toBe('main-required');
    expect(err.message).toMatch(/purpose/);
  });
});

describe('spreads: add, archive and restore', () => {
  it('slugs a Polish name by transliterating its letters', () => {
    expect(spreadSlug('Ślepy punkt')).toBe('slepy-punkt');
    expect(spreadSlug('  Żółć, gęś i łódź — ĄĆĘŁŃÓŚŹŻ! ')).toBe('zolc-ges-i-lodz-acelnoszz');
    expect(spreadSlug('???')).toBe('rozklad');
  });
  it('creates a draft with one active slot per position, the author, the next sort, and a slug that skips taken ones', () => {
    const db = freshDb();
    const s = createSpread(db, { name: 'Ślepy punkt', purpose: 'Cel', positions: positions(2) }, A1, T0);
    expect(s).toMatchObject({
      slug: 'slepy-punkt-2', status: 'draft', cardCount: 2, sort: 3,
      slots: [{ idx: 0, status: 'active' }, { idx: 1, status: 'active' }],
      updatedAt: T0.toISOString(), updatedBy: 'a1', updatedByName: 'Anna Admin', translations: { pl: 'complete', en: 'missing' },
    });
    expect(s.texts.pl).toEqual({ name: 'Ślepy punkt', purpose: 'Cel', positions: [
      { idx: 0, label: 'Etykieta 1', meaning: 'Znaczenie 1' }, { idx: 1, label: 'Etykieta 2', meaning: 'Znaczenie 2' },
    ] });
    expect(createSpread(db, { name: 'Ślepy punkt', purpose: 'Cel', positions: positions(1) }, A1, T0).slug).toBe('slepy-punkt-3');
    expect(listPublishedSpreads(db, 'pl').map((x) => x.slug)).not.toContain('slepy-punkt-2');
  });
  it('requires 1 to 10 positions with a label and a meaning, and a name and purpose, in the main language', () => {
    const db = freshDb();
    const count = () => listAdminSpreads(db).length;
    const before = count();
    expect(adminError(() => createSpread(db, { ...newSpread, positions: [] }, A1, T0)).code).toBe('positions-required');
    const blank = adminError(() => createSpread(db, { ...newSpread, positions: [{ label: 'a', meaning: 'b' }, { label: ' ', meaning: 'b' }] }, A1, T0));
    expect(blank.code).toBe('positions-required');
    expect(blank.message).toMatch(/label 2/);
    expect(adminError(() => createSpread(db, { ...newSpread, positions: positions(11) }, A1, T0)).code).toBe('too-many-slots');
    const noPurpose = adminError(() => createSpread(db, { ...newSpread, purpose: '' }, A1, T0));
    expect(noPurpose.code).toBe('main-required');
    expect(noPurpose.message).toMatch(/purpose/);
    expect(count()).toBe(before);
    expect(createSpread(db, { ...newSpread, positions: positions(10) }, A1, T0).cardCount).toBe(10);
  });
  it('adds a slot with a fresh idx in the main language and recomputes card_count', () => {
    const db = freshDb();
    const s = createSpread(db, newSpread, A1, T0);
    setSlotStatus(db, s.id, 1, 'archived', A1, T0);
    const added = addSlot(db, s.id, { label: 'Trzecie', meaning: 'Co dalej' }, { id: 'a2', name: 'Bob' }, T1);
    expect(added.slots).toEqual([{ idx: 0, status: 'active' }, { idx: 1, status: 'archived' }, { idx: 2, status: 'active' }]);
    expect(added).toMatchObject({ cardCount: 2, updatedBy: 'a2', updatedByName: 'Bob', updatedAt: T1.toISOString() });
    expect(db.prepare('SELECT card_count FROM spread WHERE id = ?').pluck().get(s.id)).toBe(2);
    expect(added.texts.pl?.positions.at(-1)).toEqual({ idx: 2, label: 'Trzecie', meaning: 'Co dalej' });
    expect(adminError(() => addSlot(db, s.id, { label: 'x', meaning: ' ' }, A1, T1)).code).toBe('main-required');
    expect(adminError(() => addSlot(db, 9999, { label: 'x', meaning: 'y' }, A1, T1)).code).toBe('not-found');
  });
  it('archives a slot keeping its text in every language, and restores it', () => {
    const db = freshDb();
    const s = createSpread(db, newSpread, A1, T0);
    saveSpreadTexts(db, s.id, 'en', { name: 'Two mirrors', purpose: 'p', positions: slotTexts([0, 1]) }, A1, T0);
    setSlotStatus(db, s.id, 0, 'archived', A1, T1);
    const archived = spreadOf(db, s.id);
    expect(archived.cardCount).toBe(1);
    expect(archived.texts.pl?.positions.map((p) => p.idx)).toEqual([0, 1]);
    expect(archived.texts.en?.positions[0]).toEqual({ idx: 0, label: 'l0', meaning: 'm0' });
    saveSpreadTexts(db, s.id, 'en', { name: 'Two mirrors', purpose: 'p', positions: [{ idx: 1, label: 'Only', meaning: 'one' }] }, A1, T1);
    expect(spreadOf(db, s.id).texts.en?.positions[0]).toEqual({ idx: 0, label: 'l0', meaning: 'm0' });
    setSlotStatus(db, s.id, 0, 'active', A1, T1);
    expect(spreadOf(db, s.id)).toMatchObject({ cardCount: 2, slots: [{ idx: 0, status: 'active' }, { idx: 1, status: 'active' }] });
    expect(adminError(() => setSlotStatus(db, s.id, 5, 'archived', A1, T1)).code).toBe('not-found');
  });
  it('refuses to archive the last active slot, with the English remedy', () => {
    const db = freshDb();
    const s = createSpread(db, newSpread, A1, T0);
    setSlotStatus(db, s.id, 0, 'archived', A1, T0);
    const err = adminError(() => setSlotStatus(db, s.id, 1, 'archived', A1, T0));
    expect(err.code).toBe('last-slot');
    expect(err.message).toMatch(/Add a new position first, then archive this one/);
    expect(spreadOf(db, s.id).cardCount).toBe(1);
  });
  it('refuses an 11th active slot, whether added or restored', () => {
    const db = freshDb();
    const s = createSpread(db, { ...newSpread, positions: positions(10) }, A1, T0);
    expect(adminError(() => addSlot(db, s.id, { label: 'x', meaning: 'y' }, A1, T0)).code).toBe('too-many-slots');
    setSlotStatus(db, s.id, 3, 'archived', A1, T0);
    addSlot(db, s.id, { label: 'x', meaning: 'y' }, A1, T0);
    expect(adminError(() => setSlotStatus(db, s.id, 3, 'active', A1, T0)).code).toBe('too-many-slots');
    expect(spreadOf(db, s.id).cardCount).toBe(10);
  });
  it('refuses to publish a spread whose active slot is incomplete in the main language', () => {
    const db = translateAll(freshDb(), 'en');
    const s = createSpread(db, newSpread, A1, T0);
    saveSpreadTexts(db, s.id, 'en', { name: 'Two mirrors', purpose: 'p', positions: slotTexts([0, 1]) }, A1, T0);
    addSlot(db, s.id, { label: 'Trzecie', meaning: 'Co dalej' }, A1, T0);
    setMainLanguage(db, 'en');
    expect(() => setSpreadStatus(db, s.id, 'published', A1, T0)).toThrow(/main-language \(en\)/);
    setSlotStatus(db, s.id, 2, 'archived', A1, T0);
    setSpreadStatus(db, s.id, 'published', A1, T0);
    expect(spreadOf(db, s.id).status).toBe('published');
  });
  it('refuses to restore a slot of a published spread that is incomplete in the main language', () => {
    const db = translateAll(freshDb(), 'en');
    const s = createSpread(db, newSpread, A1, T0);
    saveSpreadTexts(db, s.id, 'en', { name: 'Two mirrors', purpose: 'p', positions: slotTexts([0, 1]) }, A1, T0);
    addSlot(db, s.id, { label: 'Trzecie', meaning: 'Co dalej' }, A1, T0);
    setSlotStatus(db, s.id, 2, 'archived', A1, T0);
    setMainLanguage(db, 'en');
    setSpreadStatus(db, s.id, 'published', A1, T0);
    expect(() => setSlotStatus(db, s.id, 2, 'active', A1, T0)).toThrow(/main-language \(en\)/);
    expect(spreadOf(db, s.id).cardCount).toBe(2);
  });
  it('archives a spread out of the start list and restores it as a draft', () => {
    const db = freshDb();
    const s = listAdminSpreads(db).find((x) => x.slug === 'pojedynczy-wglad')!;
    db.prepare(`UPDATE spread SET status = 'published' WHERE slug = 'slepy-punkt'`).run();
    setSpreadStatus(db, s.id, 'archived', A1, T0);
    expect(spreadOf(db, s.id).status).toBe('archived');
    expect(listPublishedSpreads(db, 'pl').map((x) => x.slug)).not.toContain('pojedynczy-wglad');
    setSpreadStatus(db, s.id, 'draft', A1, T0);
    expect(spreadOf(db, s.id).status).toBe('draft');
  });
  it.each(['archived', 'draft'] as const)('refuses to move the last published spread to %s with last-spread, and keeps it published', (target) => {
    const db = freshDb();
    db.prepare(`UPDATE spread SET status = 'draft' WHERE slug != 'pojedynczy-wglad'`).run();
    const s = listAdminSpreads(db).find((x) => x.slug === 'pojedynczy-wglad')!;
    expect(adminError(() => setSpreadStatus(db, s.id, target, A1, T0))).toMatchObject({ code: 'last-spread', message: expect.stringMatching(/Publish another/) });
    expect(spreadOf(db, s.id).status).toBe('published');
    expect(listPublishedSpreads(db, 'pl').map((x) => x.slug)).toEqual(['pojedynczy-wglad']);
  });
  it('lets a draft spread be archived while one spread stays published', () => {
    const db = freshDb();
    db.prepare(`UPDATE spread SET status = 'draft' WHERE slug != 'pojedynczy-wglad'`).run();
    const other = listAdminSpreads(db).find((x) => x.slug !== 'pojedynczy-wglad')!;
    setSpreadStatus(db, other.id, 'archived', A1, T0);
    expect(spreadOf(db, other.id).status).toBe('archived');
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
  it('lists cards with arcana and axiom progress, including the admin-only fields', async () => {
    const { app } = adminApp();
    const res = await request(app).get('/admin/cards').set(admin).expect(200);
    expect(res.body.progress).toEqual({ arcana: { published: 22, target: 22 }, axioms: { published: 3, target: 3 } });
    expect(res.body.cards[0]).toMatchObject({ id: 'arcana-01', status: 'published', texts: { pl: { archetype: 'Architekt' } } });
    expect(res.body.cards[0].texts.pl.authorNotes).toMatch(/^Lazarus i Folkman/);
  });
  it('round-trips an axiom with null fields over HTTP', async () => {
    const { app } = adminApp();
    const res = await request(app).put('/admin/cards/granica').set(admin).send({ group: 'axiom', number: null, texts: { pl: axiom } }).expect(200);
    expect(res.body.texts.pl).toEqual(axiom);
  });
  it('rejects out-of-range settings with the range message', async () => {
    const { app } = adminApp();
    const res = await request(app).put('/admin/settings').set(admin).send({ dialogTurns: 21 }).expect(400);
    expect(res.body).toEqual({ code: 'invalid', message: 'Dialog turns must be a whole number between 1 and 20.' });
  });
  it('rejects the retired per-card turns key', async () => {
    const { app } = adminApp();
    const res = await request(app).put('/admin/settings').set(admin).send({ turnsPerCard: 6 }).expect(400);
    expect(res.body.code).toBe('bad-request');
  });
  it('updates a partial settings patch', async () => {
    const { app } = adminApp();
    const res = await request(app).put('/admin/settings').set(admin).send({ checkinDays: 7 }).expect(200);
    expect(res.body).toEqual({ sessionsPerDay: 5, dialogTurns: 8, checkinDays: 7, mainLanguage: 'pl' });
  });
  it('serves the main language with the settings', async () => {
    const { app } = adminApp();
    const res = await request(app).get('/admin/settings').set(admin).expect(200);
    expect(res.body).toEqual({ sessionsPerDay: 5, dialogTurns: 8, checkinDays: 3, mainLanguage: 'pl' });
  });
  it('refuses en as the main language with 409 main-incomplete naming the card, and keeps the rest of the patch unsaved', async () => {
    const { app, db } = adminApp();
    translateAll(db, 'en');
    db.prepare(`DELETE FROM card_text WHERE card_id = 'arcana-12' AND locale = 'en'`).run();
    const res = await request(app).put('/admin/settings').set(admin).send({ checkinDays: 9, mainLanguage: 'en' }).expect(409);
    expect(res.body.code).toBe('main-incomplete');
    expect(res.body.message).toContain('arcana-12');
    expect(res.body).toMatchObject({ ids: ['arcana-12'], total: 1 });
    expect(getSettings(db).checkinDays).toBe(3);
    expect(getMainLanguage(db)).toBe('pl');
  });
  it('names at most five incomplete items in the 409, card ids, spread slugs and rule ids alike, with the total', async () => {
    const { app, db } = adminApp();
    translateAll(db, 'en');
    db.prepare(`DELETE FROM card_text WHERE locale = 'en' AND card_id IN ('arcana-03', 'arcana-04', 'arcana-05', 'arcana-06')`).run();
    db.prepare(`DELETE FROM spread_text WHERE locale = 'en'`).run();
    db.prepare(`UPDATE rule_text SET body = '' WHERE locale = 'en' AND rule_id = 'manifest-1'`).run();
    const res = await request(app).put('/admin/settings').set(admin).send({ mainLanguage: 'en' }).expect(409);
    expect(res.body).toMatchObject({ code: 'main-incomplete', ids: ['arcana-03', 'arcana-04', 'arcana-05', 'arcana-06', 'pojedynczy-wglad'], total: 6 });
    expect(res.body.message).toContain('arcana-03, arcana-04, arcana-05, arcana-06, pojedynczy-wglad and 1 more');
  });
  it('switches the main language once everything is complete in it', async () => {
    const { app, db } = adminApp();
    translateAll(db, 'en');
    const res = await request(app).put('/admin/settings').set(admin).send({ mainLanguage: 'en' }).expect(200);
    expect(res.body).toEqual({ sessionsPerDay: 5, dialogTurns: 8, checkinDays: 3, mainLanguage: 'en' });
    expect(getMainLanguage(db)).toBe('en');
  });
  it('rejects a main language outside the UI locales with 400', async () => {
    const { app } = adminApp();
    const res = await request(app).put('/admin/settings').set(admin).send({ mainLanguage: 'de' }).expect(400);
    expect(res.body.code).toBe('bad-request');
  });
  it('maps admin input problems to 400/404/409, never 500', async () => {
    const { app, db, logs } = adminApp();
    await request(app).get('/admin/cards/nie-ma').set(admin).expect(404);
    await request(app).get('/admin/cards/Bad%20Id').set(admin).expect(400);
    const bad = await request(app).put('/admin/cards/nowa').set(admin).send({ group: 'arcana', number: null, texts: { pl: { ...arcana, move: '' } } }).expect(400);
    expect(bad.body.message).toMatch(/move/);
    await request(app).put('/admin/cards/nowa').set(admin).send({ group: 'nope', number: null, texts: {} }).expect(400);
    await request(app).post('/admin/cards/nie-ma/status').set(admin).send({ status: 'published' }).expect(404);
    await request(app).put('/admin/cards/pusta').set(admin).send({ group: 'air', number: null, texts: {} }).expect(200);
    await request(app).post('/admin/cards/pusta/status').set(admin).send({ status: 'published' }).expect(409);
    db.prepare(`INSERT INTO card_text (card_id, locale, name, subtitle, potential, shadow, question, move) VALUES ('pusta', 'pl', 'N', 's', 'p', 'sh', 'q', '')`).run();
    await request(app).post('/admin/cards/pusta/status').set(admin).send({ status: 'published' }).expect(409);
    await request(app).post('/admin/cards/pusta/status').set(admin).send({ status: 'weird' }).expect(400);
    await request(app).put('/admin/spreads/9999/texts/pl').set(admin).send({ name: 'x', purpose: 'p', positions: [{ idx: 0, label: 'a', meaning: 'b' }] }).expect(404);
    await request(app).put('/admin/spreads/1/texts/de').set(admin).send({ name: 'x', purpose: 'p', positions: [] }).expect(400);
    await request(app).put('/admin/spreads/1/texts/en').set(admin).send({ name: 'x', purpose: 'p', positions: slotTexts([0, 1]) }).expect(400);
    await request(app).post('/admin/spreads/9999/status').set(admin).send({ status: 'draft' }).expect(404);
    expect(logs.filter((l) => l.level === 'error')).toEqual([]);
  });
  it('round-trips a card and spread status over HTTP and serves stats', async () => {
    const { app } = adminApp();
    await request(app).put('/admin/cards/maska').set(admin).send({ group: 'arcana', number: 23, texts: { pl: arcana } }).expect(200);
    await request(app).post('/admin/cards/maska/status').set(admin).send({ status: 'published' }).expect(204);
    const c = await request(app).get('/admin/cards/maska').set(admin).expect(200);
    expect(c.body.status).toBe('published');
    const sp = await request(app).get('/admin/spreads').set(admin).expect(200);
    expect(sp.body.spreads.length).toBeGreaterThan(0);
    const st = await request(app).get('/admin/stats').set(admin).expect(200);
    expect(Object.keys(st.body).sort()).toEqual(['checkinsAnswered', 'checkinsDue', 'completionRate', 'sessionsByDay']);
  });
  it('refuses to move a retired card to draft with 409 precondition', async () => {
    const { app, db } = adminApp();
    const res = await request(app).post('/admin/cards/architekt/status').set(admin).send({ status: 'draft' }).expect(409);
    expect(res.body).toMatchObject({ code: 'precondition', message: expect.stringMatching(/archived/) });
    expect(getAdminCard(db, 'architekt')!.status).toBe('retired');
  });
  it('forbids members on every admin route', async () => {
    const { app } = adminApp();
    await request(app).get('/admin/cards').set(member).expect(403);
    await request(app).get('/admin/stats').set(member).expect(403);
    await request(app).post('/admin/cards/arcana-01/status').set(member).send({ status: 'draft' }).expect(403);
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

describe('admin-only card fields', () => {
  it('never reach a user route response', async () => {
    const { app, db, ctx } = testApp({ run: async () => ({ kind: 'ok' as const, text: 'Czy to pasuje?' }) });
    app.use('/admin', adminRouter(ctx));
    db.prepare(`UPDATE card SET status = 'draft' WHERE id != 'arcana-01'`).run();
    const notes = getAdminCard(db, 'arcana-01')!.texts.pl!.authorNotes!;
    const archetype = getAdminCard(db, 'arcana-01')!.texts.pl!.archetype!;
    const adminCards = await request(app).get('/admin/cards').set(admin).expect(200);
    expect(JSON.stringify(adminCards.body)).toContain('"authorNotes"');

    const u = (r: request.Test) => r.set('x-test-user', 'u1');
    const { body: created } = await u(request(app).post('/sessions')).send({ situation: 'Od miesięcy analizuję, czy zmienić pracę.', spreadSlug: 'pojedynczy-wglad', locale: 'en' }).expect(201);
    const responses = [
      await u(request(app).get(`/sessions/${created.id}`)).expect(200),
      await u(request(app).get('/home?locale=en')).expect(200),
      await u(request(app).get('/journal?locale=en')).expect(200),
      await u(request(app).get('/journal/export')).expect(200),
    ];
    expect(responses[0]!.body.cards[0].card.id).toBe('arcana-01');
    for (const res of responses) {
      const body = JSON.stringify(res.body);
      expect(body).not.toContain('"authorNotes"');
      expect(body).not.toContain('"archetype"');
      expect(body).not.toContain(notes.slice(0, 40));
      expect(body).not.toContain(archetype);
    }
  });
});

describe('translation editor routes', () => {
  const blankEn = { name: '', subtitle: '', archetype: null, essence: null, potential: null, shadow: null, question: '', move: null, authorNotes: null };

  it('lists the main language and every language state with cards, spreads and rules', async () => {
    const { app } = adminApp();
    const cards = await request(app).get('/admin/cards').set(admin).expect(200);
    expect(cards.body.mainLanguage).toBe('pl');
    expect(cards.body.cards[0].translations).toEqual({ pl: 'complete', en: 'missing' });
    const one = await request(app).get('/admin/cards/arcana-01').set(admin).expect(200);
    expect(one.body).toMatchObject({ mainLanguage: 'pl', translations: { pl: 'complete', en: 'missing' } });
    const spreads = await request(app).get('/admin/spreads').set(admin).expect(200);
    expect(spreads.body).toMatchObject({ mainLanguage: 'pl' });
    expect(spreads.body.spreads[0].translations).toEqual({ pl: 'complete', en: 'missing' });
    const rules = await request(app).get('/admin/rules').set(admin).expect(200);
    expect(rules.body.mainLanguage).toBe('pl');
    expect(rules.body.rules[0]).toMatchObject({ translations: { pl: 'complete', en: 'missing' }, texts: { pl: { title: 'Nie diagnozuje.' } } });
  });

  it('saving an en card translation never changes the pl row, and blanks leave the state partial', async () => {
    const { app, db } = adminApp();
    const before = getAdminCard(db, 'arcana-01')!.texts.pl;
    await request(app).put('/admin/cards/arcana-01/texts/en').set(admin).send({ ...blankEn, name: 'CONSTRUCTION' }).expect(204);
    const after = getAdminCard(db, 'arcana-01')!;
    expect(after.texts.pl).toEqual(before);
    expect(after.texts.en?.name).toBe('CONSTRUCTION');
    expect(after.translations).toEqual({ pl: 'complete', en: 'partial' });
  });

  it('refuses a pl card save with an empty essence and names the field', async () => {
    const { app, db } = adminApp();
    const pl = getAdminCard(db, 'arcana-01')!.texts.pl!;
    const res = await request(app).put('/admin/cards/arcana-01/texts/pl').set(admin).send({ ...pl, essence: '' }).expect(400);
    expect(res.body.code).toBe('main-required');
    expect(res.body.message).toMatch(/essence/);
    expect(getAdminCard(db, 'arcana-01')!.texts.pl).toEqual(pl);
  });

  it('returns 404 for a translation of an unknown card and 400 for an unknown locale', async () => {
    const { app } = adminApp();
    await request(app).put('/admin/cards/nie-ma/texts/en').set(admin).send(blankEn).expect(404);
    await request(app).put('/admin/cards/arcana-01/texts/de').set(admin).send(blankEn).expect(400);
    await request(app).put('/admin/cards/arcana-01/texts/en').set(member).send(blankEn).expect(403);
  });

  it('saves an en spread translation with blanks as partial and refuses a blank pl name', async () => {
    const { app, db } = adminApp();
    const s = listAdminSpreads(db).find((x) => x.slug === 'slepy-punkt')!;
    const plBefore = s.texts.pl;
    const blanks = { name: 'Blind spot', purpose: '', positions: [0, 1, 2].map((idx) => ({ idx, label: '', meaning: '' })) };
    await request(app).put(`/admin/spreads/${s.id}/texts/en`).set(admin).send(blanks).expect(204);
    const saved = listAdminSpreads(db).find((x) => x.id === s.id)!;
    expect(saved.texts.pl).toEqual(plBefore);
    expect(saved.translations).toEqual({ pl: 'complete', en: 'partial' });
    const res = await request(app).put(`/admin/spreads/${s.id}/texts/pl`).set(admin).send({ ...blanks, name: ' ' }).expect(400);
    expect(res.body.code).toBe('main-required');
    expect(res.body.message).toMatch(/name/);
  });

  it('saves an en rule translation without touching pl, and refuses a blank pl body', async () => {
    const { app, db } = adminApp();
    const plBefore = listRules(db)[0]!;
    await request(app).put('/admin/rules/principle-1/texts/en').set(admin).send({ title: 'Does not diagnose.', body: '' }).expect(204);
    const after = (await request(app).get('/admin/rules').set(admin).expect(200)).body.rules[0];
    expect(after).toMatchObject({ title: plBefore.title, body: plBefore.body, translations: { pl: 'complete', en: 'partial' }, texts: { en: { title: 'Does not diagnose.', body: '' } } });
    const res = await request(app).put('/admin/rules/principle-1/texts/pl').set(admin).send({ title: 'Tytuł', body: ' ' }).expect(400);
    expect(res.body).toMatchObject({ code: 'main-required' });
    expect(res.body.message).toMatch(/body/);
    await request(app).put('/admin/rules/nie-ma/texts/en').set(admin).send({ title: 'x', body: 'y' }).expect(404);
    await request(app).put('/admin/rules/principle-1/texts/en').set(member).send({ title: 'x', body: 'y' }).expect(403);
  });
});

describe('rules admin routes', () => {
  it('lists the 6 safeguards and the 10 editable rules for an admin, and forbids members', async () => {
    const { app } = adminApp();
    const res = await request(app).get('/admin/rules').set(admin).expect(200);
    expect(res.body.safeguards).toEqual([...SAFEGUARDS]);
    expect(res.body.rules).toHaveLength(10);
    expect(res.body.rules[0]).toMatchObject({ id: 'principle-1', kind: 'principle', position: 1, title: 'Nie diagnozuje.' });
    await request(app).get('/admin/rules').set(member).expect(403);
    await request(app).put('/admin/rules/principle-1').set(member).send({ title: 'x', body: 'y' }).expect(403);
  });
  it('rejects an empty or too long body, a too long title and attempts to change kind or position', async () => {
    const { app, db } = adminApp();
    await request(app).put('/admin/rules/principle-1').set(admin).send({ title: 'Tytuł', body: '' }).expect(400);
    await request(app).put('/admin/rules/principle-1').set(admin).send({ title: 'Tytuł', body: '   ' }).expect(400);
    await request(app).put('/admin/rules/principle-1').set(admin).send({ title: 'Tytuł', body: 'x'.repeat(1501) }).expect(400);
    await request(app).put('/admin/rules/principle-1').set(admin).send({ title: 'x'.repeat(81), body: 'ok' }).expect(400);
    await request(app).put('/admin/rules/principle-1').set(admin).send({ title: 'Tytuł', body: 'ok', kind: 'manifest', position: 9 }).expect(400);
    expect(listRules(db)[0]!.title).toBe('Nie diagnozuje.');
  });
  it('returns 404 for an unknown rule id, including any safeguard id', async () => {
    const { app } = adminApp();
    const res = await request(app).put('/admin/rules/nie-ma').set(admin).send({ title: 'x', body: 'y' }).expect(404);
    expect(res.body).toEqual({ code: 'not-found', message: 'Rule not found. Reload the rules list.' });
    await request(app).put('/admin/rules/safeguard-1').set(admin).send({ title: 'x', body: 'y' }).expect(404);
    await request(app).put('/admin/rules/safeguards').set(admin).send({ title: 'x', body: 'y' }).expect(404);
    await request(app).put('/admin/safeguards').set(admin).send(['x']).expect(404);
    const after = await request(app).get('/admin/rules').set(admin).expect(200);
    expect(after.body.safeguards).toEqual([...SAFEGUARDS]);
  });
  it("saves trimmed text and shows it with the editor's id and display name on the next GET", async () => {
    const { app } = adminApp();
    const put = await request(app).put('/admin/rules/principle-3').set({ ...admin, 'x-test-name': 'Anna Admin' }).send({ title: '  Nowy tytuł.  ', body: ' Nowa treść. ' }).expect(200);
    expect(put.body).toMatchObject({ id: 'principle-3', kind: 'principle', position: 3, title: 'Nowy tytuł.', body: 'Nowa treść.', updatedBy: 'a1', updatedByName: 'Anna Admin' });
    const res = await request(app).get('/admin/rules').set(admin).expect(200);
    expect(res.body.rules.find((r: { id: string }) => r.id === 'principle-3')).toEqual(put.body);
    expect(put.body.updatedAt).toEqual(expect.any(String));
  });
});

describe('rules admin: add, move, archive', () => {
  it('adds a rule, moves it, archives it and restores it', async () => {
    const { app, db } = adminApp();
    const created = await request(app).post('/admin/rules').set(admin).send({ kind: 'principle', title: 'Nowa.', body: 'Treść.' }).expect(201);
    expect(created.body).toMatchObject({ id: 'principle-8', position: 8, status: 'active' });
    await request(app).post('/admin/rules/principle-8/move').set(admin).send({ direction: 'up' }).expect(204);
    expect(listRules(db).filter((r) => r.kind === 'principle').at(-2)!.id).toBe('principle-8');
    await request(app).post('/admin/rules/principle-8/status').set(admin).send({ status: 'archived' }).expect(204);
    const list = await request(app).get('/admin/rules').set(admin).expect(200);
    expect(list.body.rules.find((r: { id: string }) => r.id === 'principle-8').status).toBe('archived');
    await request(app).post('/admin/rules/principle-8/status').set(admin).send({ status: 'active' }).expect(204);
  });
  it('answers 409 edge, with an actionable message, when a rule cannot move further', async () => {
    const { app } = adminApp();
    const down = await request(app).post('/admin/rules/manifest-3/move').set(admin).send({ direction: 'down' }).expect(409);
    expect(down.body.code).toBe('edge');
    expect(down.body.message).toMatch(/last/);
    const up = await request(app).post('/admin/rules/principle-1/move').set(admin).send({ direction: 'up' }).expect(409);
    expect(up.body.code).toBe('edge-first');
  });
  it('validates every body and 404s an unknown id', async () => {
    const { app } = adminApp();
    await request(app).post('/admin/rules').set(admin).send({ kind: 'safeguard', title: 'T', body: 'B' }).expect(400);
    await request(app).post('/admin/rules').set(admin).send({ kind: 'principle', title: ' ', body: 'B' }).expect(400);
    await request(app).post('/admin/rules').set(admin).send({ kind: 'principle', title: 'T', body: 'B', position: 1 }).expect(400);
    await request(app).post('/admin/rules/principle-1/move').set(admin).send({ direction: 'sideways' }).expect(400);
    await request(app).post('/admin/rules/principle-1/status').set(admin).send({ status: 'deleted' }).expect(400);
    await request(app).post('/admin/rules/nie-ma/move').set(admin).send({ direction: 'up' }).expect(404);
    await request(app).post('/admin/rules/nie-ma/status').set(admin).send({ status: 'archived' }).expect(404);
  });
  it('forbids members on every new route', async () => {
    const { app } = adminApp();
    await request(app).post('/admin/rules').set(member).send({ kind: 'principle', title: 'T', body: 'B' }).expect(403);
    await request(app).post('/admin/rules/principle-1/move').set(member).send({ direction: 'down' }).expect(403);
    await request(app).post('/admin/rules/principle-1/status').set(member).send({ status: 'archived' }).expect(403);
  });
  it('drops an archived manifest entry from GET /manifest and restores it', async () => {
    const { app, db } = testApp({ run: async () => ({ kind: 'ok' as const, text: '' }) });
    const title = listRules(db).find((r) => r.id === 'manifest-1')!.title;
    expect(((await request(app).get('/manifest').expect(200)).body.manifest as { title: string }[]).map((m) => m.title)).toContain(title);
    setRuleStatus(db, 'manifest-1', 'archived', 'a1', T0);
    expect(((await request(app).get('/manifest').expect(200)).body.manifest as { title: string }[]).map((m) => m.title)).not.toContain(title);
    setRuleStatus(db, 'manifest-1', 'active', 'a1', T0);
    expect(((await request(app).get('/manifest').expect(200)).body.manifest as { title: string }[]).map((m) => m.title)).toContain(title);
  });
});

describe('spread admin routes', () => {
  it('creates a draft spread with 201 and records the display name of the admin', async () => {
    const { app } = adminApp();
    const res = await request(app).post('/admin/spreads').set({ ...admin, 'x-test-name': 'Anna Admin' }).send(newSpread).expect(201);
    expect(res.body).toMatchObject({ slug: 'dwa-lustra', status: 'draft', cardCount: 2, updatedBy: 'a1', updatedByName: 'Anna Admin' });
    const list = await request(app).get('/admin/spreads').set(admin).expect(200);
    expect(list.body.spreads.map((s: { slug: string }) => s.slug)).toContain('dwa-lustra');
  });
  it('answers 400 positions-required, too-many-slots and bad-request for a bad new spread', async () => {
    const { app } = adminApp();
    expect((await request(app).post('/admin/spreads').set(admin).send({ ...newSpread, positions: [] }).expect(400)).body.code).toBe('positions-required');
    expect((await request(app).post('/admin/spreads').set(admin).send({ ...newSpread, positions: positions(11) }).expect(400)).body.code).toBe('too-many-slots');
    expect((await request(app).post('/admin/spreads').set(admin).send({ ...newSpread, slug: 'x' }).expect(400)).body.code).toBe('bad-request');
    expect((await request(app).post('/admin/spreads').set(admin).send({ ...newSpread, name: 'x'.repeat(81) }).expect(400)).body.code).toBe('bad-request');
  });
  it('adds and archives positions; archiving the last one is 409 last-slot with an English remedy', async () => {
    const { app, db } = adminApp();
    const { body: s } = await request(app).post('/admin/spreads').set(admin).send({ ...newSpread, positions: positions(1) }).expect(201);
    const added = await request(app).post(`/admin/spreads/${s.id}/slots`).set(admin).send({ label: 'Drugie', meaning: 'Znaczenie' }).expect(201);
    expect(added.body.slots).toEqual([{ idx: 0, status: 'active' }, { idx: 1, status: 'active' }]);
    await request(app).post(`/admin/spreads/${s.id}/slots/0/status`).set(admin).send({ status: 'archived' }).expect(204);
    const last = await request(app).post(`/admin/spreads/${s.id}/slots/1/status`).set(admin).send({ status: 'archived' }).expect(409);
    expect(last.body.code).toBe('last-slot');
    expect(last.body.message).toMatch(/^This is the last active position/);
    await request(app).post(`/admin/spreads/${s.id}/slots/0/status`).set(admin).send({ status: 'active' }).expect(204);
    expect(spreadOf(db, s.id).cardCount).toBe(2);
  });
  it('answers 400 too-many-slots for an 11th active position', async () => {
    const { app } = adminApp();
    const { body: s } = await request(app).post('/admin/spreads').set(admin).send({ ...newSpread, positions: positions(10) }).expect(201);
    const res = await request(app).post(`/admin/spreads/${s.id}/slots`).set(admin).send({ label: 'x', meaning: 'y' }).expect(400);
    expect(res.body.code).toBe('too-many-slots');
    expect(res.body.message).toMatch(/Archive one/);
  });
  it('answers 409 main-incomplete when publishing a spread with an incomplete main-language position', async () => {
    const { app, db } = adminApp();
    const { body: s } = await request(app).post('/admin/spreads').set(admin).send(newSpread).expect(201);
    db.prepare(`UPDATE spread_position SET meaning = '' WHERE spread_id = ? AND idx = 1 AND locale = 'pl'`).run(s.id);
    const res = await request(app).post(`/admin/spreads/${s.id}/status`).set(admin).send({ status: 'published' }).expect(409);
    expect(res.body).toMatchObject({ code: 'main-incomplete', ids: ['dwa-lustra'], total: 1 });
    expect(res.body.message).toMatch(/before publishing it/);
  });
  it('archives and restores a spread over HTTP', async () => {
    const { app, db } = adminApp();
    db.prepare(`UPDATE spread SET status = 'published' WHERE slug = 'slepy-punkt'`).run();
    await request(app).post('/admin/spreads/1/status').set(admin).send({ status: 'archived' }).expect(204);
    expect(spreadOf(db, 1).status).toBe('archived');
    await request(app).post('/admin/spreads/1/status').set(admin).send({ status: 'draft' }).expect(204);
    expect(spreadOf(db, 1).status).toBe('draft');
  });
  it('validates every body and param and 404s unknown spreads and positions', async () => {
    const { app, logs } = adminApp();
    await request(app).post('/admin/spreads/9999/slots').set(admin).send({ label: 'x', meaning: 'y' }).expect(404);
    await request(app).post('/admin/spreads/1/slots').set(admin).send({ label: 'x' }).expect(400);
    await request(app).post('/admin/spreads/1/slots/7/status').set(admin).send({ status: 'archived' }).expect(404);
    await request(app).post('/admin/spreads/1/slots/-1/status').set(admin).send({ status: 'archived' }).expect(400);
    await request(app).post('/admin/spreads/1/slots/0/status').set(admin).send({ status: 'retired' }).expect(400);
    await request(app).post('/admin/spreads/1/status').set(admin).send({ status: 'retired' }).expect(400);
    expect(logs.filter((l) => l.level === 'error')).toEqual([]);
  });
  it('forbids members on every new spread route', async () => {
    const { app } = adminApp();
    await request(app).post('/admin/spreads').set(member).send(newSpread).expect(403);
    await request(app).post('/admin/spreads/1/slots').set(member).send({ label: 'x', meaning: 'y' }).expect(403);
    await request(app).post('/admin/spreads/1/slots/0/status').set(member).send({ status: 'archived' }).expect(403);
  });
});

describe('an archived spread', () => {
  it('is absent from the start page and refused by POST /sessions with 409 spread-unavailable', async () => {
    const { app, db } = testApp({ run: async () => ({ kind: 'ok' as const, text: '' }) });
    const user = { 'x-test-user': 'u1' };
    const id = listAdminSpreads(db).find((x) => x.slug === 'pojedynczy-wglad')!.id;
    db.prepare(`UPDATE spread SET status = 'published' WHERE slug = 'slepy-punkt'`).run();
    setSpreadStatus(db, id, 'archived', A1, T0);
    const home = await request(app).get('/home?locale=pl').set(user).expect(200);
    expect(home.body.spreads.map((s: { slug: string }) => s.slug)).not.toContain('pojedynczy-wglad');
    const res = await request(app).post('/sessions').set(user)
      .send({ situation: 'Od miesięcy analizuję, czy zmienić pracę.', spreadSlug: 'pojedynczy-wglad', locale: 'pl' }).expect(409);
    expect(res.body.code).toBe('spread-unavailable');
  });
});

describe('adding, archiving and restoring cards', () => {
  const newArcana = { group: 'arcana' as const, number: 23, texts: arcana, imageId: null };
  const cardAuthor = (db: ReturnType<typeof freshDb>, id: string) =>
    db.prepare('SELECT updated_at, updated_by, updated_by_name, image_path FROM card WHERE id = ?').get(id);

  it('creates arcana 23 as arcana-23, a draft that nobody can draw, and records the author', () => {
    const db = freshDb();
    const c = createCard(db, newArcana, A1, T1);
    expect(c).toMatchObject({ id: 'arcana-23', group: 'arcana', number: 23, status: 'draft', imagePath: null, updatedBy: 'a1', updatedByName: 'Anna Admin' });
    expect(c.texts.pl).toEqual(arcana);
    expect(drawableCardIds(db, 'pl')).not.toContain('arcana-23');
    expect(cardAuthor(db, 'arcana-23')).toMatchObject({ updated_at: T1.toISOString(), updated_by: 'a1', updated_by_name: 'Anna Admin' });
  });
  it('refuses a number another arcanum has, and a number outside 1-99', () => {
    const db = freshDb();
    expect(adminError(() => createCard(db, { ...newArcana, number: 1 }, A1, T1))).toMatchObject({ code: 'number-taken', message: expect.stringMatching(/arcana-01/) });
    for (const number of [null, 0, 100, 2.5]) expect(adminError(() => createCard(db, { ...newArcana, number }, A1, T1)).code).toBe('invalid');
    expect(getAdminCard(db, 'arcana-100')).toBeNull();
  });
  it('lets a retired arcanum keep its number: archiving does not free it', () => {
    const db = freshDb();
    setCardStatus(db, 'arcana-05', 'retired', A1, T1);
    expect(adminError(() => createCard(db, { ...newArcana, number: 5 }, A1, T1)).code).toBe('number-taken');
  });
  it('names an axiom axiom-<slug> and ignores a number', () => {
    const db = freshDb();
    expect(createCard(db, { group: 'axiom', number: 7, texts: { ...axiom, name: 'Wolność Wyboru' }, imageId: null }, A1, T1)).toMatchObject({ id: 'axiom-wolnosc-wyboru', number: null });
    expect(createCard(db, { group: 'axiom', number: null, texts: { ...axiom, name: 'Wolność wyboru' }, imageId: null }, A1, T1).id).toBe('axiom-wolnosc-wyboru-2');
  });
  it('needs every required field in the main language', () => {
    const db = freshDb();
    expect(adminError(() => createCard(db, { ...newArcana, texts: { ...arcana, move: '' } }, A1, T1))).toMatchObject({ code: 'main-required', message: expect.stringMatching(/move/) });
    expect(getAdminCard(db, 'arcana-23')).toBeNull();
  });
  it('refuses to unpublish the last published card, like archiving it', () => {
    const db = freshDb();
    db.prepare(`UPDATE card SET status = 'draft' WHERE id != 'arcana-01' AND status = 'published'`).run();
    expect(adminError(() => setCardStatus(db, 'arcana-01', 'draft', A1, T1)).code).toBe('last-card');
    expect(getAdminCard(db, 'arcana-01')!.status).toBe('published');
  });
  it('answers number-taken, not a crash, when the arcana-NN id exists under another number', () => {
    const db = freshDb();
    db.prepare(`INSERT INTO card (id, "group", number, status, created_at, updated_at) VALUES ('arcana-23', 'major', NULL, 'retired', 'x', 'x')`).run();
    expect(adminError(() => createCard(db, newArcana, A1, T1)).code).toBe('number-taken');
  });
  it('refuses arcana number 0 in createCard and saveCard', () => {
    const db = freshDb();
    expect(adminError(() => createCard(db, { ...newArcana, number: 0 }, A1, T1)).code).toBe('invalid');
    expect(adminError(() => saveCard(db, { id: 'nowa', group: 'arcana', number: 0, texts: { pl: arcana } }, A1, T1)).code).toBe('invalid');
  });
  it('stores a symbol from the allowed list and refuses anything else with bad-symbol', () => {
    const db = freshDb();
    expect(createCard(db, { ...newArcana, imageId: 'arcana-05' }, A1, T1).imagePath).toBe('/apps/aporia/cards/arcana-05.svg');
    for (const imageId of ['../x', 'arcana-99', 'arcana-05.svg', '']) {
      expect(adminError(() => createCard(db, { ...newArcana, number: 24, imageId }, A1, T1)).code).toBe('bad-symbol');
    }
    expect(getAdminCard(db, 'arcana-24')).toBeNull();
  });
  it('saveCard sets, keeps and clears the symbol, and records the author', () => {
    const db = freshDb();
    const base = { id: 'arcana-01', group: 'arcana' as const, number: 1, texts: {} };
    const set = saveCard(db, { ...base, imageId: 'arcana-05' }, A1, T1);
    expect(set.imagePath).toBe('/apps/aporia/cards/arcana-05.svg');
    expect(cardAuthor(db, 'arcana-01')).toMatchObject({ updated_at: T1.toISOString(), updated_by: 'a1', updated_by_name: 'Anna Admin' });
    expect(saveCard(db, base, A1, T1).imagePath).toBe('/apps/aporia/cards/arcana-05.svg');
    expect(saveCard(db, { ...base, imageId: null }, A1, T1).imagePath).toBeNull();
  });
  it('saveCard refuses an unknown symbol with bad-symbol and changes nothing', () => {
    const db = freshDb();
    saveCard(db, { id: 'arcana-01', group: 'arcana', number: 1, texts: {}, imageId: 'arcana-05' }, A1, T1);
    for (const imageId of ['../x', 'arcana-99', 'arcana-05.svg', '']) {
      expect(adminError(() => saveCard(db, { id: 'arcana-01', group: 'arcana', number: 1, texts: {}, imageId }, A1, T1)).code).toBe('bad-symbol');
    }
    expect(getAdminCard(db, 'arcana-01')!.imagePath).toBe('/apps/aporia/cards/arcana-05.svg');
  });
  it('saveCard lets a retired legacy card change its symbol', () => {
    const db = freshDb();
    setCardStatus(db, 'arcana-05', 'retired', A1, T1);
    expect(saveCard(db, { id: 'arcana-05', group: 'arcana', number: 5, texts: {}, imageId: 'arcana-01' }, A1, T1)).toMatchObject({ status: 'retired', imagePath: '/apps/aporia/cards/arcana-01.svg' });
  });
  it('offers exactly the 25 atlas symbols and each one is a file in public/cards', () => {
    const symbols = listCardSymbols();
    expect(symbols).toHaveLength(25);
    for (const s of symbols) {
      expect(s.path).toBe(`/apps/aporia/cards/${s.id}.svg`);
      expect(existsSync(new URL(`../public/cards/${s.id}.svg`, import.meta.url))).toBe(true);
    }
  });
  it('archives and restores a published card, and records the author each time', () => {
    const db = freshDb();
    setCardStatus(db, 'arcana-05', 'retired', A1, T1);
    expect(getAdminCard(db, 'arcana-05')!.status).toBe('retired');
    expect(drawableCardIds(db, 'pl')).not.toContain('arcana-05');
    setCardStatus(db, 'arcana-05', 'published', { id: 'a2', name: 'Bob' }, T0);
    expect(drawableCardIds(db, 'pl')).toContain('arcana-05');
    expect(cardAuthor(db, 'arcana-05')).toMatchObject({ updated_by: 'a2', updated_by_name: 'Bob' });
  });
  it('refuses to archive the last published card with last-card, and keeps it published', () => {
    const db = freshDb();
    db.prepare(`UPDATE card SET status = 'draft' WHERE id != 'arcana-01' AND status = 'published'`).run();
    expect(adminError(() => setCardStatus(db, 'arcana-01', 'retired', A1, T1))).toMatchObject({ code: 'last-card', message: expect.stringMatching(/Publish another/) });
    expect(getAdminCard(db, 'arcana-01')!.status).toBe('published');
  });
  it('stamps the author on text saves and the main-language gate on publishing uses the shared required fields', () => {
    const db = freshDb();
    createCard(db, newArcana, A1, T1);
    saveCardText(db, 'arcana-23', 'pl', { ...arcana, essence: 'nowa' }, { id: 'a2', name: 'Bob' }, T0);
    expect(cardAuthor(db, 'arcana-23')).toMatchObject({ updated_by: 'a2', updated_by_name: 'Bob' });
    saveCard(db, { id: 'woda', group: 'water', number: null, texts: { pl: { ...legacy, essence: 'e', potential: null, shadow: null, move: null } } }, A1, T0);
    setCardStatus(db, 'woda', 'published', A1, T0);
    expect(getAdminCard(db, 'woda')!.status).toBe('published');
  });
});

describe('card routes: add, symbols, archive and restore', () => {
  const body = { group: 'arcana', number: 23, texts: arcana, imageId: 'arcana-05' };
  it('POST /cards creates a draft with 201 and the author', async () => {
    const { app, db } = adminApp();
    const res = await request(app).post('/admin/cards').set({ ...admin, 'x-test-name': 'Anna Admin' }).send(body).expect(201);
    expect(res.body).toMatchObject({ id: 'arcana-23', status: 'draft', imagePath: '/apps/aporia/cards/arcana-05.svg', updatedByName: 'Anna Admin' });
    expect(getAdminCard(db, 'arcana-23')!.status).toBe('draft');
  });
  it('PUT /cards/:id changes and clears the symbol, and answers 400 bad-symbol for an unknown one', async () => {
    const { app, db } = adminApp();
    const put = (b: object) => request(app).put('/admin/cards/arcana-01').set(admin).send({ group: 'arcana', number: 1, texts: {}, ...b });
    expect((await put({ imageId: 'arcana-05' }).expect(200)).body.imagePath).toBe('/apps/aporia/cards/arcana-05.svg');
    expect((await put({}).expect(200)).body.imagePath).toBe('/apps/aporia/cards/arcana-05.svg');
    expect((await put({ imageId: null }).expect(200)).body.imagePath).toBeNull();
    const bad = await put({ imageId: '../x' }).expect(400);
    expect(bad.body).toMatchObject({ code: 'bad-symbol', message: expect.stringMatching(/picker/) });
    expect(getAdminCard(db, 'arcana-01')!.imagePath).toBeNull();
  });
  it('answers 409 number-taken, 400 bad-symbol and 403 for a member', async () => {
    const { app, logs } = adminApp();
    expect((await request(app).post('/admin/cards').set(admin).send({ ...body, number: 1 }).expect(409)).body.code).toBe('number-taken');
    const bad = await request(app).post('/admin/cards').set(admin).send({ ...body, imageId: '../x' }).expect(400);
    expect(bad.body).toMatchObject({ code: 'bad-symbol', message: expect.stringMatching(/picker/) });
    await request(app).post('/admin/cards').set(member).send(body).expect(403);
    await request(app).post('/admin/cards').set(admin).send({ ...body, extra: 1 }).expect(400);
    expect(logs.filter((l) => l.level === 'error')).toEqual([]);
  });
  it('GET /cards/symbols lists the 25 symbols and is not shadowed by /cards/:id', async () => {
    const { app } = adminApp();
    const res = await request(app).get('/admin/cards/symbols').set(admin).expect(200);
    expect(res.body.symbols).toHaveLength(25);
    expect(res.body.symbols[0]).toEqual({ id: 'arcana-01', path: '/apps/aporia/cards/arcana-01.svg' });
    await request(app).get('/admin/cards/symbols').set(member).expect(403);
  });
  it('answers 409 last-spread over HTTP when the only published spread is archived', async () => {
    const { app, db } = adminApp();
    db.prepare(`UPDATE spread SET status = 'draft' WHERE slug != 'pojedynczy-wglad'`).run();
    const id = (db.prepare(`SELECT id FROM spread WHERE slug = 'pojedynczy-wglad'`).pluck().get()) as number;
    expect((await request(app).post(`/admin/spreads/${id}/status`).set(admin).send({ status: 'archived' }).expect(409)).body.code).toBe('last-spread');
  });
  it('archives over HTTP, restores, and answers 409 last-card and 409 main-incomplete', async () => {
    const { app, db } = adminApp();
    await request(app).post('/admin/cards/arcana-05/status').set(admin).send({ status: 'retired' }).expect(204);
    expect(getAdminCard(db, 'arcana-05')!.status).toBe('retired');
    await request(app).post('/admin/cards/arcana-05/status').set(admin).send({ status: 'published' }).expect(204);
    const incomplete = await request(app).post('/admin/cards/architekt/status').set(admin).send({ status: 'published' }).expect(409);
    expect(incomplete.body).toMatchObject({ code: 'main-incomplete', ids: ['architekt'], total: 1 });
    db.prepare(`UPDATE card SET status = 'draft' WHERE id != 'arcana-01' AND status = 'published'`).run();
    expect((await request(app).post('/admin/cards/arcana-01/status').set(admin).send({ status: 'retired' }).expect(409)).body.code).toBe('last-card');
    await request(app).post('/admin/cards/arcana-01/status').set(admin).send({ status: 'archived' }).expect(400);
  });
});
