import { beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { openDb, runMigrations } from '@cortex/platform-db';
import { SAFETY_CHECK_SYSTEM, aiMigrations, type CallModel } from '@cortex/platform-ai';
import { WORDLISTS, createAuth, createShareLink, createSuperadmin, migratePlatformAuth } from '@cortex/platform-auth';
import { createHost } from '../src/create-host';

let crisisNext = false;
const callModel: CallModel = async (req) => {
  if (req.system === SAFETY_CHECK_SYSTEM) return { text: crisisNext ? 'CRISIS' : 'OK', inputTokens: 1, outputTokens: 1, finishReason: 'stop' };
  return { text: 'Cień tej karty może wyglądać tak… Czy to pasuje?', inputTokens: 10, outputTokens: 10, finishReason: 'stop' };
};
let app: Awaited<ReturnType<typeof createHost>>['app'];
let dataDir = '';
let db: ReturnType<typeof openDb>;
const situation = 'Od miesięcy analizuję, czy zmienić pracę, i nie podejmuję decyzji.';

beforeAll(async () => {
  dataDir = mkdtempSync(join(tmpdir(), 'cortex-e2e-'));
  db = openDb(join(dataDir, 'platform.db'));
  const auth = createAuth({ db, secret: 's'.repeat(40), baseURL: 'http://127.0.0.1', pepper: 'p'.repeat(40), wordlists: WORDLISTS });
  await migratePlatformAuth(auth, db);
  runMigrations(db, aiMigrations);
  await createSuperadmin(auth, db, { email: 'w@example.com', name: 'W', password: 'correct horse battery' });
  ({ app } = await createHost({ platformDb: db, dataDir, auth, callModel, pepper: 'p'.repeat(40), baseURL: 'http://127.0.0.1',
    registry: [{ slug: 'aporia', load: () => import('@cortex/app-aporia/server') }] }));
});

async function joinAporia() {
  const { token } = createShareLink(db, { app: 'aporia', label: 'e2e', maxUses: null, expiresAt: null, createdBy: 'w' });
  const agent = request.agent(app);
  const res = await agent.post('/api/auth/phrase/join').send({ token, locale: 'pl' }).expect(200);
  return { agent, phrase: res.body.phrase as string };
}

describe('APORIA end to end', () => {
  it('link → phrase → restore on a fresh client → session → journal → check-in', async () => {
    const { phrase } = await joinAporia();
    const agent = request.agent(app);
    await agent.post('/api/auth/phrase/restore').send({ phrase: phrase.replaceAll('-', ' ').toUpperCase() }).expect(200);
    const created = await agent.post('/api/a/aporia/sessions').send({ situation, spreadSlug: 'pojedynczy-wglad', locale: 'pl' }).expect(201);
    const id = created.body.id as string;
    const opened = await agent.post(`/api/a/aporia/sessions/${id}/cards/0/open`).expect(200);
    expect(opened.body).toMatchObject({ kind: 'reply', aiTurns: 1 });
    await agent.post(`/api/a/aporia/sessions/${id}/cards/0/messages`).send({ text: 'Trochę pasuje.' }).expect(200);
    await agent.patch(`/api/a/aporia/sessions/${id}/cards/0`).send({ insight: 'Szukam pewności.', moveAccepted: true }).expect(204);
    await agent.post(`/api/a/aporia/sessions/${id}/close`).expect(204);
    const journal = await agent.get('/api/a/aporia/journal?locale=pl').expect(200);
    expect(journal.body.items[0].cards[0].insight).toBe('Szukam pewności.');
    expect((await agent.get('/api/a/aporia/home?locale=pl')).body.checkins).toEqual([]);
    // Stands in for a mocked clock: the host has no clock seam, so the due date moves instead.
    const appDb = openDb(join(dataDir, 'apps', 'aporia.db'));
    appDb.prepare('UPDATE session_card SET checkin_due_at = ? WHERE session_id = ?').run('2000-01-01T00:00:00.000Z', id);
    appDb.close();
    const due = await agent.get('/api/a/aporia/home?locale=pl').expect(200);
    expect(due.body.checkins).toHaveLength(1);
    const usage = db.prepare(`SELECT task, outcome FROM ai_usage WHERE app = 'aporia' ORDER BY id`).all();
    expect(usage).toContainEqual({ task: 'reading', outcome: 'ok' });
    expect(JSON.stringify(db.prepare('SELECT * FROM ai_usage').all())).not.toContain('Trochę pasuje');
  });
  it('crisis path ends the session and blocks further AI calls', async () => {
    const { agent } = await joinAporia();
    const { body } = await agent.post('/api/a/aporia/sessions').send({ situation, spreadSlug: 'pojedynczy-wglad', locale: 'pl' }).expect(201);
    await agent.post(`/api/a/aporia/sessions/${body.id}/cards/0/open`).expect(200);
    crisisNext = true;
    const r = await agent.post(`/api/a/aporia/sessions/${body.id}/cards/0/messages`).send({ text: 'nie chcę już żyć' }).expect(200);
    crisisNext = false;
    expect(r.body).toEqual({ kind: 'crisis' });
    await agent.post(`/api/a/aporia/sessions/${body.id}/cards/0/messages`).send({ text: 'halo' }).expect(409);
    expect((await agent.get(`/api/a/aporia/sessions/${body.id}`)).body.status).toBe('crisis');
  });
  it('deleting the account with the phrase removes the journal', async () => {
    const { agent, phrase } = await joinAporia();
    await agent.post('/api/a/aporia/sessions').send({ situation, spreadSlug: 'pojedynczy-wglad', locale: 'pl' }).expect(201);
    await agent.post('/api/me/delete').send({ phrase }).expect(204);
    await agent.get('/api/a/aporia/journal').expect(401);
  });
  it('superadmin sees APORIA admin and the persona prompt', async () => {
    const s = request.agent(app);
    await s.post('/api/auth/sign-in/email').send({ email: 'w@example.com', password: 'correct horse battery' }).expect(200);
    const cards = await s.get('/api/a/aporia/admin/cards').expect(200);
    expect(cards.body.progress).toEqual({ arcana: { published: 22, target: 22 }, axioms: { published: 3, target: 3 } });
    const prompts = await s.get('/api/admin/apps/aporia/prompts').expect(200);
    expect(prompts.body.prompts[0].key).toBe('persona');
  });
});
