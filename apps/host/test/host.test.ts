import { describe, expect, it, beforeAll, vi } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { openDb, runMigrations, type Db } from '@cortex/platform-db';
import { aiMigrations } from '@cortex/platform-ai';
import { CLIENT_IP_HEADER, createAuth, createShareLink, deriveShareLinkKey, createSuperadmin, migratePlatformAuth, type CortexAuth } from '@cortex/platform-auth';
import type { RegistryEntry } from '@cortex/platform-server';
import { createHost } from '../src/create-host';
import { deleted, failingRegistry, faultyDeleteRegistry, healthyRegistry, registry } from './fixtures';

const words = { pl: Array.from({ length: 2048 }, (_, i) => `s${i}ab`), en: Array.from({ length: 2048 }, (_, i) => `w${i}ab`) };

interface Booted { app: Express; db: Db; auth: CortexAuth; dataDir: string; bootErrors: string }

async function boot(reg: readonly RegistryEntry[], opts: { webDist?: string; beforeHost?: (db: Db) => void } = {}): Promise<Booted> {
  const dataDir = mkdtempSync(join(tmpdir(), 'cortex-host-'));
  const db = openDb(join(dataDir, 'platform.db'));
  const auth = createAuth({ db, secret: 's'.repeat(40), baseURL: 'http://127.0.0.1', pepper: 'p'.repeat(40), wordlists: words });
  await migratePlatformAuth(auth, db);
  runMigrations(db, aiMigrations);
  await createSuperadmin(auth, db, { email: 'w@example.com', name: 'W', password: 'correct horse battery' });
  opts.beforeHost?.(db);
  const info = vi.spyOn(console, 'log').mockImplementation(() => {});
  const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
  try {
    const { app } = await createHost({
      platformDb: db, dataDir, registry: reg, auth, pepper: 'p'.repeat(40), shareLinkKey: deriveShareLinkKey('s'.repeat(40)), baseURL: 'http://127.0.0.1', webDist: opts.webDist,
      callModel: async () => ({ text: 'OK', inputTokens: 1, outputTokens: 1, finishReason: 'stop' }),
    });
    return { app, db, auth, dataDir, bootErrors: errors.mock.calls.flat().map(String).join('\n') };
  } finally {
    info.mockRestore();
    errors.mockRestore();
  }
}

async function superadminAgent(app: Express) {
  const agent = request.agent(app);
  await agent.post('/api/auth/sign-in/email').send({ email: 'w@example.com', password: 'correct horse battery' }).expect(200);
  return agent;
}
async function anonymousAgent(h: Booted, slug = 'good') {
  const { token } = createShareLink(h.db, { app: slug, label: 't', maxUses: null, expiresAt: null, createdBy: 'w' }, deriveShareLinkKey('s'.repeat(40)));
  const agent = request.agent(h.app);
  const res = await agent.post('/api/auth/phrase/join').send({ token, locale: 'pl' }).expect(200);
  return { agent, phrase: (res.body as { phrase: string }).phrase, token };
}

async function withConsoleOutput<T>(fn: () => Promise<T>): Promise<{ result: T; logged: string }> {
  const spies = (['log', 'warn', 'error'] as const).map((m) => vi.spyOn(console, m).mockImplementation(() => {}));
  try {
    const result = await fn();
    return { result, logged: spies.flatMap((s) => s.mock.calls.flat().map(String)).join('\n') };
  } finally {
    for (const s of spies) s.mockRestore();
  }
}

let main: Booted;
let admin: Awaited<ReturnType<typeof superadminAgent>>;

beforeAll(async () => {
  main = await boot(registry);
  admin = await superadminAgent(main.app);
});

describe('host', () => {
  it('broken app is isolated', async () => {
    expect(main.bootErrors).toContain('migration exploded');
    expect(main.bootErrors).toContain('Invalid app manifest');
    const health = await request(main.app).get('/api/health').expect(200);
    expect(health.body.apps).toEqual({ good: 'ok', other: 'ok', broken: 'unavailable', badmeta: 'unavailable' });
    await admin.get('/api/a/broken/ping').expect(503);
    const cat = await admin.get('/api/catalogue').expect(200);
    expect(cat.body.apps.map((a: { slug: string }) => a.slug).sort()).toEqual(['good', 'other']);
    await admin.get('/api/a/good/ping').expect(200);
  });
  it('closes the database of an app that failed to load', () => {
    expect(existsSync(join(main.dataDir, 'apps', 'broken.db'))).toBe(true);
    expect(existsSync(join(main.dataDir, 'apps', 'broken.db-wal'))).toBe(false);
  });
  it('signed-out requests get 401 with a hint', async () => {
    const res = await request(main.app).get('/api/a/good/ping').expect(401);
    expect(res.body.message).toMatch(/Sign in/);
  });
  it('anonymous member reaches its app but not other apps or admin routes', async () => {
    const { agent } = await anonymousAgent(main);
    await agent.get('/api/a/good/ping').expect(200);
    await agent.get('/api/a/good/admin-only').expect(403);
    await agent.get('/api/a/other/ping').expect(403);
    const cat = await agent.get('/api/catalogue').expect(200);
    expect(cat.body.apps.map((a: { slug: string }) => a.slug)).toEqual(['good']);
    const me = await agent.get('/api/me').expect(200);
    expect(me.body.user).toMatchObject({ isAnonymous: true, isSuperadmin: false });
  });
  it('a throwing handler returns 500 JSON and the host keeps serving', async () => {
    const { result: res, logged } = await withConsoleOutput(() => admin.get('/api/a/good/boom').expect(500));
    expect(res.body.message).toMatch(/good/);
    expect(logged).toContain('handler exploded');
    await admin.get('/api/a/good/ping').expect(200);
  });
  it('a rejecting async handler returns 500 JSON from its app and other apps keep serving', async () => {
    const { result: res, logged } = await withConsoleOutput(() => admin.get('/api/a/good/async-boom').expect(500));
    expect(res.body).toMatchObject({ code: 'app-error' });
    expect(res.body.message).toMatch(/good/);
    expect(logged).toContain('async handler exploded');
    await admin.get('/api/a/other/ping').expect(200);
  });
  it('an error after the response started is handed on, not answered twice', async () => {
    const { result, logged } = await withConsoleOutput(() => admin.get('/api/a/good/half-sent').then(() => 'answered', () => 'aborted'));
    expect(result).toBe('aborted');
    expect(logged).toContain('failed mid-response');
    expect(logged).not.toMatch(/Cannot set headers/);
    await admin.get('/api/a/good/ping').expect(200);
  });
  it('rejected request bodies get their 4xx status and a client message, not an app failure', async () => {
    const bad = await withConsoleOutput(() => admin.post('/api/a/good/echo').set('content-type', 'application/json').send('{"oops'));
    expect(bad.result.status).toBe(400);
    expect(bad.result.body).toMatchObject({ code: 'bad-json' });
    expect(bad.logged).not.toContain('oops');
    const big = await withConsoleOutput(() => admin.post('/api/a/good/echo').send({ text: 'x'.repeat(250 * 1024) }));
    expect(big.result.status).toBe(413);
    expect(big.result.body).toMatchObject({ code: 'payload-too-large' });
  });
  it('currentUser without requireRole fails with an actionable 500', async () => {
    const { result: res, logged } = await withConsoleOutput(() => admin.get('/api/a/good/no-guard').expect(500));
    expect(res.body).toMatchObject({ code: 'app-error' });
    expect(logged).toContain('called without requireRole()');
  });
  it('apps see the host-resolved client IP, never a client-sent one', async () => {
    const res = await request(main.app).get('/api/a/good/client-ip').set(CLIENT_IP_HEADER, '6.6.6.6').expect(200);
    expect(res.body.header).toBe(res.body.ip);
    expect(res.body.header).not.toBe('6.6.6.6');
  });
});

describe('app invites', () => {
  const tokenOf = (url: string) => url.split('#t=')[1] ?? '';
  it('issues, finds, reveals and revokes a single-use invite', async () => {
    const created = await admin.post('/api/a/good/invite').expect(200);
    const { id, url } = created.body as { id: string; url: string };
    expect(url).toMatch(/^https?:\/\/[^/]+\/good\/welcome#t=[A-Za-z0-9_-]{20,}$/);
    const token = tokenOf(url);
    expect((await admin.post('/api/a/good/invite-id').send({ token }).expect(200)).body).toEqual({ id });
    expect((await admin.get(`/api/a/good/invite/${id}`).expect(200)).body).toEqual({ url });

    await admin.delete(`/api/a/good/invite/${id}`).expect(204);
    expect((await admin.get(`/api/a/good/invite/${id}`).expect(200)).body).toEqual({ url: null });
    await admin.delete(`/api/a/good/invite/${id}`).expect(204);
    const join = await request(main.app).post('/api/auth/phrase/join').send({ token, locale: 'pl' }).expect(400);
    expect(join.body).toMatchObject({ code: 'link-revoked' });
  });
  it('does not resolve a token from another app', async () => {
    const { url } = (await admin.post('/api/a/good/invite').expect(200)).body as { url: string };
    const res = await admin.post('/api/a/other/invite-id').send({ token: tokenOf(url) }).expect(200);
    expect(res.body).toEqual({ id: null });
  });
  it('refuses to issue invites for an app that is not link-phrase', async () => {
    const { result: res, logged } = await withConsoleOutput(() => admin.post('/api/a/other/invite').expect(500));
    expect(res.body).toMatchObject({ code: 'app-error' });
    expect(logged).toContain('invites are for link-phrase apps');
  });
});

describe('security headers', () => {
  it.each(['/api/health', '/api/a/good/ping', '/api/nope'])('sets them on %s and hides x-powered-by', async (path) => {
    const res = await request(main.app).get(path);
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['referrer-policy']).toBe('no-referrer');
    expect(res.headers['x-frame-options']).toBe('DENY');
    expect(res.headers['content-security-policy']).toBe("frame-ancestors 'none'");
    expect(res.headers['x-powered-by']).toBeUndefined();
  });
});

describe('session lifetime', () => {
  const DAY = 86_400_000;
  const sessionExpiry = (db: Db): number => {
    const v = db.prepare('SELECT expiresAt FROM session ORDER BY createdAt DESC LIMIT 1').pluck().get();
    return typeof v === 'number' ? v : new Date(String(v)).getTime();
  };
  it('signs a phrase user in for 60 days', async () => {
    const h = await boot(healthyRegistry);
    await anonymousAgent(h);
    expect(sessionExpiry(h.db) - Date.now()).toBeGreaterThan(59 * DAY);
  });
  it('a session older than a day is extended and its cookie re-sent by any API request', async () => {
    const h = await boot(healthyRegistry);
    const { agent } = await anonymousAgent(h);
    const fresh = await agent.get('/api/me').expect(200);
    expect(fresh.headers['set-cookie']).toBeUndefined();
    const aged = new Date(Date.now() + 58 * DAY);
    const raw = h.db.prepare('SELECT expiresAt FROM session ORDER BY createdAt DESC LIMIT 1').pluck().get();
    h.db.prepare('UPDATE session SET expiresAt = ?').run(typeof raw === 'number' ? aged.getTime() : aged.toISOString());
    const res = await agent.get('/api/me').expect(200);
    const cookies = ([] as string[]).concat(res.headers['set-cookie'] ?? []);
    expect(cookies.some((c) => /session_token=/.test(c) && /Max-Age=5184000/.test(c))).toBe(true);
    expect(sessionExpiry(h.db) - Date.now()).toBeGreaterThan(59 * DAY);
  });
});

describe('self-delete', () => {
  it('signed-out callers get 401', async () => {
    const res = await request(main.app).post('/api/me/delete').send({ phrase: 'a b c d e' }).expect(401);
    expect(res.body.code).toBe('signed-out');
  });
  it('a superadmin gets 403', async () => {
    const res = await admin.post('/api/me/delete').send({ phrase: 'a b c d e' }).expect(403);
    expect(res.body.code).toBe('forbidden');
  });
  it('is refused with 503 while an app is unavailable, and nothing is deleted', async () => {
    const { agent, phrase } = await anonymousAgent(main);
    const id = (await agent.get('/api/me')).body.user.id as string;
    const res = await agent.post('/api/me/delete').send({ phrase }).expect(503);
    expect(res.body.message).toMatch(/broken/);
    expect(res.body.message).toMatch(/badmeta/);
    expect(res.body.message).toMatch(/try again later/i);
    expect(deleted.filter((d) => d.endsWith(`:${id}`))).toEqual([]);
    await agent.get('/api/a/good/ping').expect(200);
  });
  it('anonymous user deletes everything with their phrase', async () => {
    const h = await boot(healthyRegistry);
    const { agent, phrase } = await anonymousAgent(h);
    const id = (await agent.get('/api/me')).body.user.id as string;
    await agent.post('/api/me/delete').send({ phrase: 'wrong-wrong-wrong-wrong-wrong' }).expect(403);
    await agent.post('/api/me/delete').send({ phrase }).expect(204);
    expect(deleted).toContain(`good:${id}`);
    expect(deleted).toContain(`other:${id}`);
    await agent.get('/api/a/good/ping').expect(401);
  });
  it('keeps the platform user when an app cleanup throws, and says to retry', async () => {
    const h = await boot(faultyDeleteRegistry);
    const { agent, phrase } = await anonymousAgent(h);
    const { result: res, logged } = await withConsoleOutput(() => agent.post('/api/me/delete').send({ phrase }));
    expect(res.status).toBe(500);
    expect(res.body.code).toBe('cleanup-failed');
    expect(res.body.message).toMatch(/did not finish.*Try again later/);
    expect(logged).toContain('faulty-delete');
    expect(logged).toContain('app cleanup exploded');
    expect(logged).not.toContain(phrase);
    await agent.get('/api/a/good/ping').expect(200);
  });
});

describe('load failures', () => {
  let h: Booted;
  beforeAll(async () => {
    h = await boot(failingRegistry, {
      beforeHost: (db) => db.exec(`CREATE TRIGGER refuse_org BEFORE INSERT ON organization WHEN NEW.slug = 'org-fails'
        BEGIN SELECT RAISE(ABORT, 'organization insert refused'); END`),
    });
  });
  it('marks each failing app unavailable and keeps the rest', async () => {
    const health = await request(h.app).get('/api/health').expect(200);
    expect(health.body.apps).toEqual({ good: 'ok', 'server-throws': 'unavailable', 'load-rejects': 'unavailable', 'bad-role': 'unavailable', 'org-fails': 'unavailable' });
    expect(h.bootErrors).toContain('server factory exploded');
    expect(h.bootErrors).toContain('module import exploded');
    expect(h.bootErrors).toContain('organization insert refused');
  });
  it('rejects requireRole with a role the manifest does not declare', () => {
    expect(h.bootErrors).toMatch(/requireRole\(\\?"editor\\?"\) in bad-role: .* is not in meta\.roles \(admin, member\)/);
  });
  it('closes the database of an app whose organization setup failed', () => {
    expect(existsSync(join(h.dataDir, 'apps', 'org-fails.db-wal'))).toBe(false);
  });
});

describe('web shell', () => {
  it('serves the SPA for non-API paths without a session lookup, and 404 JSON for unknown API paths', async () => {
    const webDist = mkdtempSync(join(tmpdir(), 'cortex-web-'));
    mkdirSync(join(webDist, 'assets'));
    writeFileSync(join(webDist, 'index.html'), '<!doctype html><title>shell</title>');
    const h = await boot(healthyRegistry, { webDist });
    const getSession = vi.spyOn(h.auth.api, 'getSession');
    try {
      const page = await request(h.app).get('/good/some/page').expect(200);
      expect(page.text).toContain('<title>shell</title>');
      expect(getSession).not.toHaveBeenCalled();
      const api = await request(h.app).get('/api/nope').expect(404);
      expect(api.body.code).toBe('not-found');
    } finally {
      getSession.mockRestore();
    }
  });
});

// The restore-spoof test leaves 127.0.0.1 blocked for /phrase/restore on the main host for 15 minutes,
// and Better Auth allows 3 sign-ins per 10 s per IP, so later sign-in tests here use distinct x-forwarded-for values.
describe('client IP and auth logging', () => {
  it('a client-sent x-cortex-client-ip does not change the restore rate-limit key', async () => {
    for (let i = 0; i < 5; i++) {
      await request(main.app).post('/api/auth/phrase/restore').set(CLIENT_IP_HEADER, `10.0.0.${i}`).send({ phrase: 'no such phrase at all here' }).expect(401);
    }
    await request(main.app).post('/api/auth/phrase/restore').set(CLIENT_IP_HEADER, '10.0.0.99').send({ phrase: 'no such phrase at all here' }).expect(429);
  });
  it("Better Auth's rate limiter keys on the proxy-resolved client IP, not a client-sent header", async () => {
    const wrong = { email: 'w@example.com', password: 'wrong password here' };
    const warned = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      // A multi-hop X-Forwarded-For is unusable to Better Auth's default header reading (it would fall back to one shared
      // bucket), so distinct proxied clients staying under the 3-per-10s sign-in limit proves it reads the host's header.
      for (let i = 0; i < 4; i++) {
        await request(main.app).post('/api/auth/sign-in/email').set('x-forwarded-for', `203.0.113.9, 198.51.100.${i}`).send(wrong).expect(401);
      }
      for (let i = 0; i < 3; i++) {
        await request(main.app).post('/api/auth/sign-in/email').set('x-forwarded-for', '198.51.100.77').set(CLIENT_IP_HEADER, `10.1.0.${i}`).send(wrong).expect(401);
      }
      await request(main.app).post('/api/auth/sign-in/email').set('x-forwarded-for', '198.51.100.77').set(CLIENT_IP_HEADER, '10.1.0.99').send(wrong).expect(429);
    } finally {
      warned.mockRestore();
    }
  });
  it('never logs the share token or the phrase of a join', async () => {
    const spies = (['log', 'info', 'warn', 'error'] as const).map((m) => vi.spyOn(console, m).mockImplementation(() => {}));
    try {
      const { phrase, token } = await anonymousAgent(main);
      const output = spies.flatMap((s) => s.mock.calls.flat().map(String)).join('\n');
      expect(output).not.toContain(token);
      expect(output).not.toContain(phrase);
    } finally {
      for (const s of spies) s.mockRestore();
    }
  });
});
