import { describe, expect, it, beforeAll, vi } from 'vitest';
import request from 'supertest';
import { mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { openDb, runMigrations } from '@cortex/platform-db';
import { aiMigrations } from '@cortex/platform-ai';
import { CLIENT_IP_HEADER, createAuth, createShareLink, createSuperadmin, migratePlatformAuth } from '@cortex/platform-auth';
import { createHost } from '../src/create-host';
import { deleted, registry } from './fixtures';

const words = { pl: Array.from({ length: 2048 }, (_, i) => `s${i}ab`), en: Array.from({ length: 2048 }, (_, i) => `w${i}ab`) };
let app: Awaited<ReturnType<typeof createHost>>['app'];
let db: ReturnType<typeof openDb>;

beforeAll(async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'cortex-host-'));
  db = openDb(join(dataDir, 'platform.db'));
  const auth = createAuth({ db, secret: 's'.repeat(40), baseURL: 'http://127.0.0.1', pepper: 'p'.repeat(40), wordlists: words });
  await migratePlatformAuth(auth, db);
  runMigrations(db, aiMigrations);
  await createSuperadmin(auth, db, { email: 'w@example.com', name: 'W', password: 'correct horse battery' });
  const info = vi.spyOn(console, 'log').mockImplementation(() => {});
  const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
  try {
    ({ app } = await createHost({ platformDb: db, dataDir, registry, auth, pepper: 'p'.repeat(40), baseURL: 'http://127.0.0.1', callModel: async () => ({ text: 'OK', inputTokens: 1, outputTokens: 1 }) }));
    const logged = errors.mock.calls.flat().map(String).join('\n');
    expect(logged).toContain('migration exploded');
    expect(logged).toContain('Invalid app manifest');
  } finally {
    info.mockRestore();
    errors.mockRestore();
  }
});

async function superadminAgent() {
  const agent = request.agent(app);
  await agent.post('/api/auth/sign-in/email').send({ email: 'w@example.com', password: 'correct horse battery' }).expect(200);
  return agent;
}
async function anonymousAgent(slug = 'good') {
  const { token } = createShareLink(db, { app: slug, label: 't', maxUses: null, expiresAt: null, createdBy: 'w' });
  const agent = request.agent(app);
  const res = await agent.post('/api/auth/phrase/join').send({ token, locale: 'pl' }).expect(200);
  return { agent, phrase: (res.body as { phrase: string }).phrase, token };
}

describe('host', () => {
  it('broken app is isolated', async () => {
    const health = await request(app).get('/api/health').expect(200);
    expect(health.body.apps).toEqual({ good: 'ok', other: 'ok', broken: 'unavailable', badmeta: 'unavailable' });
    const s = await superadminAgent();
    await s.get('/api/a/broken/ping').expect(503);
    const cat = await s.get('/api/catalogue').expect(200);
    expect(cat.body.apps.map((a: { slug: string }) => a.slug).sort()).toEqual(['good', 'other']);
    await s.get('/api/a/good/ping').expect(200);
  });
  it('signed-out requests get 401 with a hint', async () => {
    const res = await request(app).get('/api/a/good/ping').expect(401);
    expect(res.body.message).toMatch(/Sign in/);
  });
  it('anonymous member reaches its app but not other apps or admin routes', async () => {
    const { agent } = await anonymousAgent();
    await agent.get('/api/a/good/ping').expect(200);
    await agent.get('/api/a/good/admin-only').expect(403);
    await agent.get('/api/a/other/ping').expect(403);
    const cat = await agent.get('/api/catalogue').expect(200);
    expect(cat.body.apps.map((a: { slug: string }) => a.slug)).toEqual(['good']);
    const me = await agent.get('/api/me').expect(200);
    expect(me.body.user).toMatchObject({ isAnonymous: true, isSuperadmin: false });
  });
  it('a throwing handler returns 500 JSON and the host keeps serving', async () => {
    const s = await superadminAgent();
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const res = await s.get('/api/a/good/boom').expect(500);
      expect(res.body.message).toMatch(/good/);
      expect(errors.mock.calls.flat().map(String).join('\n')).toContain('handler exploded');
    } finally {
      errors.mockRestore();
    }
    await s.get('/api/a/good/ping').expect(200);
  });
  it('anonymous user deletes everything with their phrase', async () => {
    const { agent, phrase } = await anonymousAgent();
    const me = await agent.get('/api/me');
    const id = me.body.user.id as string;
    await agent.post('/api/me/delete').send({ phrase: 'wrong-wrong-wrong-wrong-wrong' }).expect(403);
    await agent.post('/api/me/delete').send({ phrase }).expect(204);
    expect(deleted).toContain(`good:${id}`);
    expect(deleted).toContain(`other:${id}`);
    await agent.get('/api/a/good/ping').expect(401);
  });
});

describe('client IP and auth logging', () => {
  it('a client-sent x-cortex-client-ip does not change the restore rate-limit key', async () => {
    for (let i = 0; i < 5; i++) {
      await request(app).post('/api/auth/phrase/restore').set(CLIENT_IP_HEADER, `10.0.0.${i}`).send({ phrase: 'no such phrase at all here' }).expect(401);
    }
    await request(app).post('/api/auth/phrase/restore').set(CLIENT_IP_HEADER, '10.0.0.99').send({ phrase: 'no such phrase at all here' }).expect(429);
  });
  it("Better Auth's rate limiter keys on the proxy-resolved client IP, not a client-sent header", async () => {
    const wrong = { email: 'w@example.com', password: 'wrong password here' };
    const warned = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      // A multi-hop X-Forwarded-For is unusable to Better Auth's default header reading (it would fall back to one shared
      // bucket), so distinct proxied clients staying under the 3-per-10s sign-in limit proves it reads the host's header.
      for (let i = 0; i < 4; i++) {
        await request(app).post('/api/auth/sign-in/email').set('x-forwarded-for', `203.0.113.9, 198.51.100.${i}`).send(wrong).expect(401);
      }
      for (let i = 0; i < 3; i++) {
        await request(app).post('/api/auth/sign-in/email').set('x-forwarded-for', '198.51.100.77').set(CLIENT_IP_HEADER, `10.1.0.${i}`).send(wrong).expect(401);
      }
      await request(app).post('/api/auth/sign-in/email').set('x-forwarded-for', '198.51.100.77').set(CLIENT_IP_HEADER, '10.1.0.99').send(wrong).expect(429);
    } finally {
      warned.mockRestore();
    }
  });
  it('never logs the share token or the phrase of a join', async () => {
    const spies = (['log', 'info', 'warn', 'error'] as const).map((m) => vi.spyOn(console, m).mockImplementation(() => {}));
    try {
      const { phrase, token } = await anonymousAgent();
      const output = spies.flatMap((s) => s.mock.calls.flat().map(String)).join('\n');
      expect(output).not.toContain(token);
      expect(output).not.toContain(phrase);
    } finally {
      for (const s of spies) s.mockRestore();
    }
  });
});
