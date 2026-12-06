import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { adminApp, testApp } from './route-helpers';
import { adminRouter } from '../src/server/admin-routes';
import { getAdminCard, listAdminSpreads, deckProgress, saveCard, saveSpreadTexts, setCardStatus, setSpreadStatus, stats } from '../src/server/admin';
import { drawableCardIds, getCardView } from '../src/server/deck';
import { getMainLanguage, getSettings } from '../src/server/settings';
import { SAFEGUARDS, listRules, setRuleStatus } from '../src/server/rules';
import { createSession, closeSession } from '../src/server/sessions';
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
    setCardStatus(db, 'arcana-05', 'draft');
    setCardStatus(db, 'axiom-czas', 'draft');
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
    saveCard(db, { id: 'maska', group: 'arcana', number: 22, texts: { pl: arcana } }, T0);
    expect(drawableCardIds(db, 'pl')).not.toContain('maska');
    setCardStatus(db, 'maska', 'published');
    expect(drawableCardIds(db, 'en')).toContain('maska');
  });
  it('saves an axiom without potential, shadow or move', () => {
    const db = freshDb();
    expect(saveCard(db, { id: 'granica', group: 'axiom', number: null, texts: { pl: axiom } }, T0).texts.pl).toEqual(axiom);
    setCardStatus(db, 'granica', 'published');
    expect(getCardView(db, 'granica', 'pl')).toMatchObject({ name: 'GRANICA', potential: null, move: null });
  });
  it('stores blank optional fields as null and edits the archetype and author notes', () => {
    const db = freshDb();
    const pl = { ...getAdminCard(db, 'arcana-01')!.texts.pl!, archetype: 'Budowniczy', authorNotes: '  ' };
    expect(saveCard(db, { id: 'arcana-01', group: 'arcana', number: 1, texts: { pl } }, T0).texts.pl).toMatchObject({ archetype: 'Budowniczy', authorNotes: null });
  });
  it('a card with only English text is drawable in en but not in pl', () => {
    const db = freshDb();
    saveCard(db, { id: 'maska', group: 'arcana', number: null, texts: { en: { ...arcana, name: 'MASK' } } }, T0);
    setCardStatus(db, 'maska', 'published');
    expect(drawableCardIds(db, 'en')).toContain('maska');
    expect(drawableCardIds(db, 'pl')).not.toContain('maska');
  });
  it('rejects incomplete locale text and bad ids', () => {
    const db = freshDb();
    expect(() => saveCard(db, { id: 'nowa', group: 'arcana', number: null, texts: { pl: { ...arcana, move: '' } } }, T0)).toThrow(/move/);
    expect(() => saveCard(db, { id: 'nowa', group: 'arcana', number: null, texts: { pl: { ...arcana, essence: null } } }, T0)).toThrow(/essence/);
    expect(() => saveCard(db, { id: 'nowa', group: 'axiom', number: null, texts: { pl: { ...axiom, question: ' ' } } }, T0)).toThrow(/question/);
    expect(() => saveCard(db, { id: 'nowa', group: 'major', number: null, texts: { pl: { ...legacy, shadow: '' } } }, T0)).toThrow(/shadow/);
    expect(() => saveCard(db, { id: 'Bad Id', group: 'arcana', number: null, texts: { pl: arcana } }, T0)).toThrow(/id/);
    expect(() => saveCard(db, { id: 'nowa', group: 'arcana', number: 23, texts: { pl: arcana } }, T0)).toThrow(/Number/);
  });
  it('keeps a retired card retired: it cannot be published or unpublished', () => {
    const db = freshDb();
    expect(() => setCardStatus(db, 'architekt', 'published')).toThrow(/retired/);
    expect(() => setCardStatus(db, 'architekt', 'draft')).toThrow(/retired/);
    expect(getAdminCard(db, 'architekt')!.status).toBe('retired');
    expect(drawableCardIds(db, 'pl')).not.toContain('architekt');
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
  it('keeps the stored text of a language the save leaves out', () => {
    const db = freshDb();
    translateAll(db, 'en');
    const saved = saveCard(db, { id: 'arcana-01', group: 'arcana', number: 1, texts: {} }, T0);
    expect(Object.keys(saved.texts).sort()).toEqual(['en', 'pl']);
  });
  it('unpublishing keeps the card readable for journals', () => {
    const db = freshDb();
    setCardStatus(db, 'arcana-01', 'draft');
    expect(drawableCardIds(db, 'pl')).not.toContain('arcana-01');
    expect(getCardView(db, 'arcana-01', 'pl')?.name).toBe('KONSTRUKCJA');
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
    await request(app).put('/admin/spreads/9999/texts/pl').set(admin).send({ name: 'x', purpose: 'p', positions: [{ label: 'a', meaning: 'b' }] }).expect(404);
    await request(app).put('/admin/spreads/1/texts/de').set(admin).send({ name: 'x', purpose: 'p', positions: [] }).expect(400);
    await request(app).put('/admin/spreads/1/texts/en').set(admin).send({ name: 'x', purpose: 'p', positions: [{ label: 'a', meaning: 'b' }, { label: 'a', meaning: 'b' }] }).expect(400);
    await request(app).post('/admin/spreads/9999/status').set(admin).send({ status: 'draft' }).expect(404);
    expect(logs.filter((l) => l.level === 'error')).toEqual([]);
  });
  it('round-trips a card and spread status over HTTP and serves stats', async () => {
    const { app } = adminApp();
    await request(app).put('/admin/cards/maska').set(admin).send({ group: 'arcana', number: 22, texts: { pl: arcana } }).expect(200);
    await request(app).post('/admin/cards/maska/status').set(admin).send({ status: 'published' }).expect(204);
    const c = await request(app).get('/admin/cards/maska').set(admin).expect(200);
    expect(c.body.status).toBe('published');
    const sp = await request(app).get('/admin/spreads').set(admin).expect(200);
    expect(sp.body.spreads.length).toBeGreaterThan(0);
    const st = await request(app).get('/admin/stats').set(admin).expect(200);
    expect(Object.keys(st.body).sort()).toEqual(['checkinsAnswered', 'checkinsDue', 'completionRate', 'sessionsByDay']);
  });
  it('refuses to change the status of a retired card with 409', async () => {
    const { app, db } = adminApp();
    const res = await request(app).post('/admin/cards/architekt/status').set(admin).send({ status: 'published' }).expect(409);
    expect(res.body).toMatchObject({ code: 'precondition', message: expect.stringMatching(/retired/) });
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
    const blanks = { name: 'Blind spot', purpose: '', positions: [1, 2, 3].map(() => ({ label: '', meaning: '' })) };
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
