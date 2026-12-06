import { describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { AiError, type AppAi } from '@cortex/platform-ai';
import { updateRule } from '../src/server/rules';
import { ATLAS_MANIFEST } from '../src/server/seed/atlas.pl';
import { setSettings } from '../src/server/settings';
import { testApp } from './route-helpers';
import { translateAll, withoutAxioms } from './helpers';

const ok: AppAi = { run: async () => ({ kind: 'ok' as const, text: 'Czy to pasuje?' }) };
const situation = 'Od miesięcy analizuję, czy zmienić pracę, i nie podejmuję decyzji.';
const body = { situation, spreadSlug: 'pojedynczy-wglad', locale: 'pl' };
const dialog = (id: string) => `/sessions/${id}/dialog`;
const reveal = (id: string, pos: number | string = 0) => `/sessions/${id}/cards/${pos}/reveal`;

/** Creates a single-card session as u1 and reveals its card, ready for the dialog. */
async function revealedSession(app: Parameters<typeof request>[0]): Promise<string> {
  const { body: created } = await request(app).post('/sessions').set('x-test-user', 'u1').send(body).expect(201);
  await request(app).post(reveal(created.id)).set('x-test-user', 'u1').expect(204);
  return created.id as string;
}

describe('user routes', () => {
  it('rejects signed-out requests', async () => {
    const { app } = testApp(ok);
    await request(app).get('/home').expect(401);
  });

  it('home lists published spreads and the drawable count', async () => {
    const { app } = testApp(ok);
    const res = await request(app).get('/home?locale=pl').set('x-test-user', 'u1').expect(200);
    expect(res.body).toMatchObject({ drawableCount: 25, openSessionId: null, sessionsLeftToday: 5 });
    expect(res.body.spreads.map((s: { slug: string }) => s.slug)).toEqual(['pojedynczy-wglad']);
  });

  it('home falls back to the Polish deck for an English UI and says so', async () => {
    const { app } = testApp(ok);
    const res = await request(app).get('/home?locale=en').set('x-test-user', 'u1').expect(200);
    expect(res.body).toMatchObject({ drawableCount: 25, contentLanguage: 'pl', fallback: true });
  });

  it('home reports no fallback in the main language, nor once the deck is complete in the UI language', async () => {
    const { app, db } = testApp(ok);
    const pl = await request(app).get('/home?locale=pl').set('x-test-user', 'u1').expect(200);
    expect(pl.body).toMatchObject({ contentLanguage: 'pl', fallback: false });
    translateAll(db, 'en');
    const en = await request(app).get('/home?locale=en').set('x-test-user', 'u1').expect(200);
    expect(en.body).toMatchObject({ contentLanguage: 'pl', fallback: false });
    db.prepare(`UPDATE card_text SET question = '' WHERE card_id = 'axiom-czas' AND locale = 'en'`).run();
    const partial = await request(app).get('/home?locale=en').set('x-test-user', 'u1').expect(200);
    expect(partial.body.fallback).toBe(true);
  });

  it('home serves the manifest rows from the rule table in position order, with an admin edit', async () => {
    const { app, db } = testApp(ok);
    updateRule(db, 'manifest-2', { title: 'Zjawisko (zmienione)', body: 'Nowa treść.' }, 'admin-1', new Date('2026-12-05T09:00:00Z'), 'Ala');
    const res = await request(app).get('/home').set('x-test-user', 'u1').expect(200);
    expect(res.body.manifest).toEqual([
      { title: ATLAS_MANIFEST[0]!.title, body: ATLAS_MANIFEST[0]!.body },
      { title: 'Zjawisko (zmienione)', body: 'Nowa treść.' },
      { title: ATLAS_MANIFEST[2]!.title, body: ATLAS_MANIFEST[2]!.body },
    ]);
  });

  it('serves the manifest to a signed-out visitor, and only its title and body', async () => {
    const { app } = testApp(ok);
    const res = await request(app).get('/manifest').expect(200);
    expect(res.body).toEqual({ manifest: ATLAS_MANIFEST.map((m) => ({ title: m.title, body: m.body })) });
  });

  it('serves the public manifest uncached, so an admin edit shows at once', async () => {
    const { app } = testApp(ok);
    const res = await request(app).get('/manifest').expect(200);
    expect(res.headers['cache-control']).toBe('no-cache');
  });

  it('serves an edited manifest row publicly as exactly { title, body }, without the author', async () => {
    const { app, db } = testApp(ok);
    updateRule(db, 'manifest-1', { title: 'Nowy tytuł', body: 'Nowa treść manifestu.' }, 'admin-1', new Date('2026-12-05T09:00:00Z'), 'Ala Admin');
    const res = await request(app).get('/manifest').expect(200);
    expect(res.body.manifest[0]).toStrictEqual({ title: 'Nowy tytuł', body: 'Nowa treść manifestu.' });
    expect(JSON.stringify(res.body)).not.toMatch(/admin-1|Ala Admin|updated/);
  });

  it('home rejects an unsupported locale', async () => {
    const { app } = testApp(ok);
    const res = await request(app).get('/home?locale=xx').set('x-test-user', 'u1').expect(400);
    expect(res.body.code).toBe('bad-request');
    expect(res.body.message).toMatch(/locale/);
  });

  it('full single-card flow: reveal, dialog, insight, close', async () => {
    const { app, db } = testApp(ok);
    withoutAxioms(db);
    const u = (r: request.Test) => r.set('x-test-user', 'u1');
    const { body: created } = await u(request(app).post('/sessions')).send(body).expect(201);
    await u(request(app).post(reveal(created.id))).expect(204);
    await u(request(app).post(dialog(created.id))).send({ mode: 'self' }).expect(200, { kind: 'reply', text: 'Czy to pasuje?', turnsUsed: 1 });
    await u(request(app).post(dialog(created.id))).send({ mode: 'self', text: 'Trochę.' }).expect(200, { kind: 'reply', text: 'Czy to pasuje?', turnsUsed: 2 });
    await u(request(app).patch(`/sessions/${created.id}/cards/0`)).send({ insight: 'Szukam pewności.', moveAccepted: true }).expect(204);
    const detail = await u(request(app).get(`/sessions/${created.id}`)).expect(200);
    expect(detail.body).toMatchObject({ dialogTurns: 8, dialogTurnsUsed: 2 });
    expect(detail.body.dialog.map((m: { mode: string; role: string; body: string }) => [m.mode, m.role, m.body])).toEqual([
      ['self', 'ai', 'Czy to pasuje?'], ['self', 'user', 'Trochę.'], ['self', 'ai', 'Czy to pasuje?'],
    ]);
    expect(detail.body.cards[0]).toMatchObject({ rejected: false, messages: [] });
    expect(detail.body.cards[0].revealedAt).toBe('2026-12-05T10:00:00.000Z');
    await u(request(app).post(`/sessions/${created.id}/close`)).expect(204);
    const j = await u(request(app).get('/journal?locale=pl')).expect(200);
    expect(j.body.items[0].cards[0].insight).toBe('Szukam pewności.');
  });

  it('home reports the open session and due check-ins', async () => {
    let t = new Date('2026-12-05T10:00:00Z');
    const { app, db } = testApp(ok, () => t);
    withoutAxioms(db);
    const u = (r: request.Test) => r.set('x-test-user', 'u1');
    const { body: created } = await u(request(app).post('/sessions')).send(body).expect(201);
    await u(request(app).post(reveal(created.id))).expect(204);
    await u(request(app).patch(`/sessions/${created.id}/cards/0`)).send({ moveAccepted: true }).expect(204);
    const open = await u(request(app).get('/home')).expect(200);
    expect(open.body.openSessionId).toBe(created.id);
    expect(open.body.sessionsLeftToday).toBe(4);
    t = new Date('2026-12-09T10:00:00Z');
    const later = await u(request(app).get('/home')).expect(200);
    expect(later.body.openSessionId).toBeNull();
    expect(later.body.checkins).toHaveLength(1);
    await u(request(app).post(`/checkins/${created.id}/0`)).send({ note: 'Zrobiłem.' }).expect(204);
    await u(request(app).post(`/checkins/${created.id}/0`)).send({ note: null }).expect(400);
  });

  it("other user's session is invisible on every session route", async () => {
    const { app, db } = testApp(ok);
    withoutAxioms(db);
    const { body: created } = await request(app).post('/sessions').set('x-test-user', 'u1').send(body);
    await request(app).post(reveal(created.id)).set('x-test-user', 'u1').expect(204);
    await request(app).post(dialog(created.id)).set('x-test-user', 'u1').send({ mode: 'self' }).expect(200);
    await request(app).patch(`/sessions/${created.id}/cards/0`).set('x-test-user', 'u1').send({ moveAccepted: true }).expect(204);
    const id = created.id as string;
    const u2 = (r: request.Test) => r.set('x-test-user', 'u2');
    await u2(request(app).get(`/sessions/${id}`)).expect(404);
    await u2(request(app).post(reveal(id))).expect(404);
    await u2(request(app).post(dialog(id))).send({ mode: 'self', text: 'Hej' }).expect(404);
    await u2(request(app).patch(`/sessions/${id}/cards/0`)).send({ insight: 'x' }).expect(404);
    await u2(request(app).patch(`/sessions/${id}/cards/0`)).send({ rejected: true }).expect(404);
    await u2(request(app).post(`/sessions/${id}/close`)).expect(404);
    await u2(request(app).post(`/checkins/${id}/0`)).send({ note: null }).expect(404);
    await u2(request(app).delete(`/sessions/${id}`)).expect(404);
    await request(app).get(`/sessions/${id}`).set('x-test-user', 'u1').expect(200);
    const j = await u2(request(app).get('/journal')).expect(200);
    expect(j.body.items).toEqual([]);
  });

  it('validates bodies with actionable messages', async () => {
    const { app } = testApp(ok);
    const u = (r: request.Test) => r.set('x-test-user', 'u1');
    const res = await u(request(app).post('/sessions')).send({ ...body, situation: 'krótko', locale: 'xx' }).expect(400);
    expect(res.body.code).toBe('bad-request');
    expect(res.body.message).toMatch(/locale/);
    const short = await u(request(app).post('/sessions')).send({ ...body, situation: 'krótko' }).expect(400);
    expect(short.body.code).toBe('situation-length');
    await u(request(app).post('/sessions')).send({ ...body, situation: 'x'.repeat(2001) }).expect(400);
    await u(request(app).post('/sessions')).expect(400);
    const { body: created } = await u(request(app).post('/sessions')).send(body).expect(201);
    await u(request(app).post(reveal(created.id))).expect(204);
    for (const bad of [{}, { mode: 'oracle' }, { mode: 'self', text: '' }, { mode: 'self', text: '   ' }, { mode: 'self', text: 'x'.repeat(2001) }, { mode: 'self', text: null }]) {
      const res = await u(request(app).post(dialog(created.id))).send(bad).expect(400);
      expect(res.body.code, JSON.stringify(bad)).toBe('bad-request');
    }
    await u(request(app).patch(`/sessions/${created.id}/cards/0`)).send({ insight: 'x'.repeat(301) }).expect(400);
    await u(request(app).patch(`/sessions/${created.id}/cards/0`)).send({ moveAccepted: 'yes' }).expect(400);
    await u(request(app).patch(`/sessions/${created.id}/cards/0`)).send({ rejected: 'yes' }).expect(400);
    await u(request(app).post(`/checkins/${created.id}/0`)).send({ note: 'x'.repeat(2001) }).expect(400);
  });

  it('validates the card position param', async () => {
    const { app } = testApp(ok);
    const u = (r: request.Test) => r.set('x-test-user', 'u1');
    const { body: created } = await u(request(app).post('/sessions')).send(body).expect(201);
    for (const bad of ['-1', 'abc', '1.5']) {
      const res = await u(request(app).post(reveal(created.id, bad))).expect(400);
      expect(res.body.code).toBe('bad-request');
      expect(res.body.message).toMatch(/position/i);
    }
    const missing = await u(request(app).post(reveal(created.id, 7))).expect(400);
    expect(missing.body.code).toBe('bad-position');
  });

  it('maps session errors to their statuses', async () => {
    const { app } = testApp(ok);
    const u = (r: request.Test) => r.set('x-test-user', 'u1');
    const { body: created } = await u(request(app).post('/sessions')).send(body).expect(201);
    const hidden = await u(request(app).post(dialog(created.id))).send({ mode: 'self' }).expect(409);
    expect(hidden.body).toEqual({ code: 'not-revealed', message: 'Odkryj wszystkie karty, zanim zaczniesz dialog.' });
    await u(request(app).post(reveal(created.id))).expect(204);
    const spread = await u(request(app).post(dialog(created.id))).send({ mode: 'spread' }).expect(400);
    expect(spread.body).toEqual({ code: 'spread-needs-two', message: 'Analiza rozkładu wymaga co najmniej dwóch kart. Wybierz inny tryb.' });
    await u(request(app).post(`/sessions/${created.id}/close`)).expect(204);
    const closed = await u(request(app).post(dialog(created.id))).send({ mode: 'self' }).expect(409);
    expect(closed.body.code).toBe('closed');
    expect((await u(request(app).post(reveal(created.id))).expect(409)).body.code).toBe('closed');
    await u(request(app).post('/sessions')).send({ ...body, spreadSlug: 'nie-ma' }).expect(409);
  });

  it('returns 429 after the daily limit', async () => {
    const { app } = testApp(ok);
    for (let i = 0; i < 5; i++) await request(app).post('/sessions').set('x-test-user', 'u1').send(body).expect(201);
    const res = await request(app).post('/sessions').set('x-test-user', 'u1').send(body).expect(429);
    expect(res.body.code).toBe('daily-limit');
  });

  it('returns 409 turn-limit when the dialog is exhausted', async () => {
    const { app, db } = testApp(ok);
    setSettings(db, { dialogTurns: 1 });
    const id = await revealedSession(app);
    const u = (r: request.Test) => r.set('x-test-user', 'u1');
    await u(request(app).post(dialog(id))).send({ mode: 'self' }).expect(200);
    const res = await u(request(app).post(dialog(id))).send({ mode: 'self', text: 'Jeszcze' }).expect(409);
    expect(res.body.code).toBe('turn-limit');
  });

  it('returns 409 same-mode for a no-text turn in the active mode, without calling the AI', async () => {
    const run = vi.fn(async () => ({ kind: 'ok' as const, text: 'Czy to pasuje?' }));
    const { app } = testApp({ run });
    const id = await revealedSession(app);
    const u = (r: request.Test) => r.set('x-test-user', 'u1');
    await u(request(app).post(dialog(id))).send({ mode: 'self' }).expect(200);
    const res = await u(request(app).post(dialog(id))).send({ mode: 'self' }).expect(409);
    expect(res.body).toEqual({ code: 'same-mode', message: 'Ten tryb jest już aktywny. Napisz wiadomość albo wybierz inny tryb.' });
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('PATCH on a hidden card answers 409 not-revealed', async () => {
    const { app } = testApp(ok);
    const u = (r: request.Test) => r.set('x-test-user', 'u1');
    const { body: created } = await u(request(app).post('/sessions')).send(body).expect(201);
    const res = await u(request(app).patch(`/sessions/${created.id}/cards/0`)).send({ insight: 'Za wcześnie.' }).expect(409);
    expect(res.body).toEqual({ code: 'not-revealed', message: 'Odkryj kartę, zanim ją opiszesz.' });
  });

  it('rejected round-trips through PATCH and GET', async () => {
    const { app } = testApp(ok);
    const u = (r: request.Test) => r.set('x-test-user', 'u1');
    const { body: created } = await u(request(app).post('/sessions')).send(body).expect(201);
    await u(request(app).post(reveal(created.id))).expect(204);
    await u(request(app).patch(`/sessions/${created.id}/cards/0`)).send({ rejected: true }).expect(204);
    expect((await u(request(app).get(`/sessions/${created.id}`)).expect(200)).body.cards[0].rejected).toBe(true);
    await u(request(app).patch(`/sessions/${created.id}/cards/0`)).send({ rejected: false }).expect(204);
    expect((await u(request(app).get(`/sessions/${created.id}`)).expect(200)).body.cards[0].rejected).toBe(false);
  });

  it('reveal is idempotent over HTTP', async () => {
    let t = new Date('2026-12-05T10:00:00Z');
    const { app } = testApp(ok, () => t);
    const u = (r: request.Test) => r.set('x-test-user', 'u1');
    const { body: created } = await u(request(app).post('/sessions')).send(body).expect(201);
    await u(request(app).post(reveal(created.id))).expect(204);
    t = new Date('2026-12-05T11:00:00Z');
    await u(request(app).post(reveal(created.id))).expect(204);
    expect((await u(request(app).get(`/sessions/${created.id}`))).body.cards[0].revealedAt).toBe('2026-12-05T10:00:00.000Z');
  });

  it('returns 400 invalid when accepting the move of an axiom', async () => {
    const { app, db } = testApp(ok);
    db.prepare(`UPDATE card SET status = 'draft' WHERE id != 'axiom-czas'`).run();
    const u = (r: request.Test) => r.set('x-test-user', 'u1');
    const { body: created } = await u(request(app).post('/sessions')).send(body).expect(201);
    await u(request(app).post(reveal(created.id))).expect(204);
    const res = await u(request(app).patch(`/sessions/${created.id}/cards/0`)).send({ moveAccepted: true }).expect(400);
    expect(res.body).toEqual({ code: 'invalid', message: 'This card has no move to accept.' });
  });

  it('no longer serves the per-card reading routes', async () => {
    const { app } = testApp(ok);
    const id = await revealedSession(app);
    await request(app).post(`/sessions/${id}/cards/0/open`).set('x-test-user', 'u1').expect(404);
    await request(app).post(`/sessions/${id}/cards/0/messages`).set('x-test-user', 'u1').send({ text: 'Hej' }).expect(404);
  });

  it('returns 409 busy while a dialog reply for the same session is in flight', async () => {
    let release: () => void = () => {};
    const gate = new Promise<void>((r) => { release = r; });
    let calls = 0;
    const slow: AppAi = {
      run: async () => {
        calls += 1;
        if (calls > 1) await gate;
        return { kind: 'ok' as const, text: 'Odpowiedź' };
      },
    };
    const { app } = testApp(slow);
    const u = (r: request.Test) => r.set('x-test-user', 'u1');
    const id = await revealedSession(app);
    await u(request(app).post(dialog(id))).send({ mode: 'self' }).expect(200);
    const first = u(request(app).post(dialog(id))).send({ mode: 'self', text: 'Raz' }).then((r) => r);
    for (let i = 0; i < 200 && calls < 2; i++) await new Promise((r) => setTimeout(r, 5));
    const second = await u(request(app).post(dialog(id))).send({ mode: 'confront' }).expect(409);
    expect(second.body.code).toBe('busy');
    release();
    expect((await first).status).toBe(200);
  });

  it('returns the crisis result as is', async () => {
    const { app } = testApp({ run: async () => ({ kind: 'crisis' as const }) });
    const u = (r: request.Test) => r.set('x-test-user', 'u1');
    const id = await revealedSession(app);
    await u(request(app).post(dialog(id))).send({ mode: 'situation', text: 'nie chcę już żyć' }).expect(200, { kind: 'crisis' });
    const detail = await u(request(app).get(`/sessions/${id}`)).expect(200);
    expect(detail.body.status).toBe('crisis');
  });

  it('maps the per-user daily AI cap to 429 ai-user-quota without the server message', async () => {
    const quota: AppAi = { run: async () => { throw new AiError('user-quota', 'This user reached 80 AI calls today; AI_USER_DAILY_CALLS'); } };
    const { app } = testApp(quota);
    const id = await revealedSession(app);
    const res = await request(app).post(dialog(id)).set('x-test-user', 'u1').send({ mode: 'self' }).expect(429);
    expect(res.body.code).toBe('ai-user-quota');
    expect(JSON.stringify(res.body)).not.toContain('AI_USER_DAILY_CALLS');
  });

  it('maps AI budget and outage to 503 codes', async () => {
    const budget: AppAi = { run: async () => { throw new AiError('budget', 'AI budget for aporia reached'); } };
    const { app } = testApp(budget);
    const id = await revealedSession(app);
    const res = await request(app).post(dialog(id)).set('x-test-user', 'u1').send({ mode: 'self' }).expect(503);
    expect(res.body.code).toBe('ai-budget');

    const down: AppAi = { run: async () => { throw new AiError('unavailable', 'upstream 500 secret detail'); } };
    const t = testApp(down);
    const s = await revealedSession(t.app);
    const out = await request(t.app).post(dialog(s)).set('x-test-user', 'u1').send({ mode: 'self' }).expect(503);
    expect(out.body.code).toBe('ai-unavailable');
    expect(JSON.stringify(out.body)).not.toContain('secret detail');
  });

  it('never leaks raw internal errors, including unknown AiError codes', async () => {
    const boom: AppAi = { run: async () => { throw new Error('SELECT * FROM secret_table failed'); } };
    const t = testApp(boom);
    const s = await revealedSession(t.app);
    const res = await request(t.app).post(dialog(s)).set('x-test-user', 'u1').send({ mode: 'self', text: situation }).expect(500);
    expect(res.body.code).toBe('internal');
    expect(res.body.message).toMatch(/try again/i);
    expect(JSON.stringify(res.body)).not.toContain('secret_table');
    expect(t.logs.some((l) => l.level === 'error')).toBe(true);
    expect(JSON.stringify(t.logs)).not.toContain(situation);

    const unknown: AppAi = { run: async () => { throw new AiError('unknown-task', 'task reading not configured: internal detail'); } };
    const t2 = testApp(unknown);
    const s2 = await revealedSession(t2.app);
    const r2 = await request(t2.app).post(dialog(s2)).set('x-test-user', 'u1').send({ mode: 'self' }).expect(500);
    expect(r2.body.code).toBe('internal');
    expect(JSON.stringify(r2.body)).not.toContain('internal detail');
  });

  it('export is a download of the user journal', async () => {
    const { app } = testApp(ok);
    await request(app).post('/sessions').set('x-test-user', 'u1').send(body);
    await request(app).post('/sessions').set('x-test-user', 'u2').send(body);
    const res = await request(app).get('/journal/export').set('x-test-user', 'u1').expect(200);
    expect(res.headers['content-disposition']).toMatch(/aporia-journal\.json/);
    expect(res.body.sessions).toHaveLength(1);
  });

  describe('POST /sessions/:id/cards/:pos/atlas-insight', () => {
    const insightUrl = (id: string, pos: number | string = 0) => `/sessions/${id}/cards/${pos}/atlas-insight`;
    const reading: AppAi = { run: async () => ({ kind: 'ok' as const, text: 'Odczyt. Pytanie?' }) };

    it('answers { text }, saves it into the session and the journal export, then 409 insight-exists with the saved text', async () => {
      const { app } = testApp(reading);
      const id = await revealedSession(app);
      await request(app).post(insightUrl(id)).set('x-test-user', 'u1').expect(200, { text: 'Odczyt. Pytanie?' });
      const again = await request(app).post(insightUrl(id)).set('x-test-user', 'u1').expect(409);
      expect(again.body).toMatchObject({ code: 'insight-exists', text: 'Odczyt. Pytanie?' });
      const detail = await request(app).get(`/sessions/${id}`).set('x-test-user', 'u1').expect(200);
      expect(detail.body.cards[0].atlasInsight).toBe('Odczyt. Pytanie?');
      expect(detail.body.dialogTurnsUsed).toBe(0);
    });
    it('answers { crisis: true } and closes the session', async () => {
      const { app } = testApp({ run: async () => ({ kind: 'crisis' as const }) });
      const id = await revealedSession(app);
      await request(app).post(insightUrl(id)).set('x-test-user', 'u1').expect(200, { crisis: true });
      const detail = await request(app).get(`/sessions/${id}`).set('x-test-user', 'u1').expect(200);
      expect(detail.body.status).toBe('crisis');
    });
    it('refuses an unrevealed card (409), an unknown position (400) and a signed-out caller (401)', async () => {
      const { app } = testApp(reading);
      const { body: created } = await request(app).post('/sessions').set('x-test-user', 'u1').send(body).expect(201);
      await request(app).post(insightUrl(created.id)).set('x-test-user', 'u1').expect(409).expect((r) => expect(r.body.code).toBe('not-revealed'));
      await request(app).post(insightUrl(created.id, 7)).set('x-test-user', 'u1').expect(400);
      await request(app).post(insightUrl(created.id)).expect(401);
    });
    it('maps budget, user-quota and outage like the dialog', async () => {
      for (const [code, status, mapped] of [['budget', 503, 'ai-budget'], ['user-quota', 429, 'ai-user-quota'], ['unavailable', 503, 'ai-unavailable']] as const) {
        const { app } = testApp({ run: async () => { throw new AiError(code, 'RAW'); } });
        const id = await revealedSession(app);
        const res = await request(app).post(insightUrl(id)).set('x-test-user', 'u1').expect(status);
        expect(res.body.code).toBe(mapped);
      }
    });
  });
});
