import { describe, expect, it, beforeAll, vi } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';
import { mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { openDb, runMigrations, type Db } from '@cortex/platform-db';
import { SAFETY_RULES, aiMigrations, type CallModel } from '@cortex/platform-ai';
import { createAuth, createShareLink, deriveShareLinkKey, createSuperadmin, migratePlatformAuth } from '@cortex/platform-auth';
import type { RegistryEntry } from '@cortex/platform-server';
import { createHost } from '../src/create-host';
import { deleted, faultyDeleteRegistry, healthyRegistry, registry } from './fixtures';

const words = { pl: Array.from({ length: 2048 }, (_, i) => `s${i}ab`), en: Array.from({ length: 2048 }, (_, i) => `w${i}ab`) };
const okModel: CallModel = async () => ({ text: 'OK', inputTokens: 1, outputTokens: 1, finishReason: 'stop' });

interface Booted { app: Express; db: Db }

async function boot(reg: readonly RegistryEntry[], callModel: CallModel = okModel): Promise<Booted> {
  const dataDir = mkdtempSync(join(tmpdir(), 'cortex-admin-'));
  const db = openDb(join(dataDir, 'platform.db'));
  const auth = createAuth({ db, secret: 's'.repeat(40), baseURL: 'http://127.0.0.1', pepper: 'p'.repeat(40), wordlists: words });
  await migratePlatformAuth(auth, db);
  runMigrations(db, aiMigrations);
  await createSuperadmin(auth, db, { email: 'w@example.com', name: 'W', password: 'correct horse battery' });
  const info = vi.spyOn(console, 'log').mockImplementation(() => {});
  const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
  try {
    const { app } = await createHost({ platformDb: db, dataDir, registry: reg, auth, pepper: 'p'.repeat(40), shareLinkKey: deriveShareLinkKey('s'.repeat(40)), baseURL: 'http://127.0.0.1', callModel });
    return { app, db };
  } finally {
    info.mockRestore();
    errors.mockRestore();
  }
}

// Better Auth allows 3 sign-ins per 10 s per IP; the host trusts X-Forwarded-For from loopback, so each sign-in gets its own IP.
let signIns = 0;
async function signIn(target: Express, email: string, password: string) {
  const agent = request.agent(target);
  signIns += 1;
  await agent.post('/api/auth/sign-in/email').set('x-forwarded-for', `198.18.${Math.floor(signIns / 250)}.${signIns % 250}`)
    .send({ email, password }).expect(200);
  return agent;
}
const superadminOf = (h: Booted) => signIn(h.app, 'w@example.com', 'correct horse battery');

async function anonymousOf(h: Booted, slug = 'good') {
  const { token } = createShareLink(h.db, { app: slug, label: 't', maxUses: null, expiresAt: null, createdBy: 'w' }, deriveShareLinkKey('s'.repeat(40)));
  const agent = request.agent(h.app);
  await agent.post('/api/auth/phrase/join').send({ token, locale: 'pl' }).expect(200);
  return { agent };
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
let app: Express;
const superadminAgent = () => superadminOf(main);
const anonymousAgent = () => anonymousOf(main);

beforeAll(async () => {
  main = await boot(registry);
  app = main.app;
});

describe('admin API', () => {
  it('member cannot use admin API', async () => {
    const { agent } = await anonymousAgent();
    await agent.get('/api/admin/apps/good/members').expect(403);
    await agent.post('/api/admin/apps/good/share-links').send({ label: 'x', maxUses: 1, expiresAt: null }).expect(403);
  });
  it('superadmin creates an app admin who can manage links and add members', async () => {
    const s = await superadminAgent();
    await s.post('/api/admin/apps/good/accounts').send({ email: 'author@example.com', name: 'Author', password: 'another long pass', role: 'admin' }).expect(201);
    const author = await signIn(app, 'author@example.com', 'another long pass');
    const created = await author.post('/api/admin/apps/good/share-links').send({ label: 'beta', maxUses: 30, expiresAt: null }).expect(201);
    expect(created.body.url).toMatch(/\/good\/welcome#t=[^?]+$/);
    await author.get('/api/admin/apps/other/members').expect(403);
  });
  it('app admin creates a member account but cannot grant the admin role', async () => {
    const s = await superadminAgent();
    await s.post('/api/admin/apps/good/accounts').send({ email: 'lead@example.com', name: 'Lead', password: 'another long pass', role: 'admin' }).expect(201);
    const lead = await signIn(app, 'lead@example.com', 'another long pass');
    await lead.post('/api/admin/apps/good/accounts').send({ email: 'newbie@example.com', name: 'Newbie', password: 'another long pass', role: 'member' }).expect(201);
    const denied = await lead.post('/api/admin/apps/good/accounts').send({ email: 'sneaky@example.com', name: 'Sneaky', password: 'another long pass', role: 'admin' }).expect(403);
    expect(denied.body.code).toBe('forbidden');
    expect(denied.body.message).toMatch(/superadmin/);
    expect(main.db.prepare("SELECT count(*) FROM user WHERE email = 'sneaky@example.com'").pluck().get()).toBe(0);
  });
  it('app admin cannot promote a member to admin or change another admin\'s role; the superadmin can', async () => {
    const s = await superadminAgent();
    await s.post('/api/admin/apps/good/accounts').send({ email: 'chief@example.com', name: 'Chief', password: 'another long pass', role: 'admin' }).expect(201);
    const peer = await s.post('/api/admin/apps/good/accounts').send({ email: 'peer@example.com', name: 'Peer', password: 'another long pass', role: 'admin' }).expect(201);
    const chief = await signIn(app, 'chief@example.com', 'another long pass');
    const member = await chief.post('/api/admin/apps/good/accounts').send({ email: 'climber@example.com', name: 'Climber', password: 'another long pass', role: 'member' }).expect(201);
    const promote = await chief.patch(`/api/admin/apps/good/members/${member.body.userId}`).send({ role: 'admin' }).expect(403);
    expect(promote.body).toEqual({ code: 'admin-only', message: 'Only the superadmin can change or remove an app admin. Ask the superadmin.' });
    const demote = await chief.patch(`/api/admin/apps/good/members/${peer.body.userId}`).send({ role: 'member' }).expect(403);
    expect(demote.body).toEqual({ code: 'admin-only', message: 'Only the superadmin can change or remove an app admin. Ask the superadmin.' });
    const roleOf = (id: string) => main.db.prepare("SELECT m.role FROM member m JOIN organization o ON o.id = m.organizationId WHERE o.slug = 'good' AND m.userId = ?").pluck().get(id);
    expect(roleOf(member.body.userId)).toBe('member');
    expect(roleOf(peer.body.userId)).toBe('admin');
    await s.patch(`/api/admin/apps/good/members/${member.body.userId}`).send({ role: 'admin' }).expect(204);
    expect(roleOf(member.body.userId)).toBe('admin');
  });
  it('app admin removes a member but not an app admin or the superadmin; the superadmin removes an app admin', async () => {
    const s = await superadminAgent();
    const ownerId = (await s.get('/api/me')).body.user.id as string;
    await s.post('/api/admin/apps/good/accounts').send({ email: 'warden@example.com', name: 'Warden', password: 'another long pass', role: 'admin' }).expect(201);
    const fellow = await s.post('/api/admin/apps/good/accounts').send({ email: 'fellow@example.com', name: 'Fellow', password: 'another long pass', role: 'admin' }).expect(201);
    const warden = await signIn(app, 'warden@example.com', 'another long pass');
    const plain = await warden.post('/api/admin/apps/good/accounts').send({ email: 'leaver@example.com', name: 'Leaver', password: 'another long pass', role: 'member' }).expect(201);
    const isMember = (id: string) => main.db.prepare("SELECT count(*) FROM member m JOIN organization o ON o.id = m.organizationId WHERE o.slug = 'good' AND m.userId = ?").pluck().get(id) === 1;
    for (const id of [fellow.body.userId as string, ownerId]) {
      const denied = await warden.delete(`/api/admin/apps/good/members/${id}`).expect(403);
      expect(denied.body).toEqual({ code: 'admin-only', message: 'Only the superadmin can change or remove an app admin. Ask the superadmin.' });
      expect(isMember(id)).toBe(true);
    }
    await warden.delete(`/api/admin/apps/good/members/${plain.body.userId}`).expect(204);
    expect(isMember(plain.body.userId)).toBe(false);
    await s.delete(`/api/admin/apps/good/members/${fellow.body.userId}`).expect(204);
    expect(isMember(fellow.body.userId)).toBe(false);
  });
  it('attaches an existing email to a second app, keeping its password, and answers 409 when already a member', async () => {
    const s = await superadminAgent();
    await s.post('/api/admin/apps/good/accounts').send({ email: 'shared@example.com', name: 'Shared', password: 'another long pass', role: 'member' }).expect(201);
    const attached = await s.post('/api/admin/apps/other/accounts').send({ email: 'Shared@Example.com', name: 'Ignored', password: 'a different password', role: 'member' }).expect(200);
    expect(attached.body).toMatchObject({ attached: true, userId: expect.any(String) });
    const user = await signIn(app, 'shared@example.com', 'another long pass');
    await user.get('/api/a/other/ping').expect(200);
    const again = await s.post('/api/admin/apps/other/accounts').send({ email: 'shared@example.com', name: 'Shared', password: 'another long pass', role: 'member' }).expect(409);
    expect(again.body.code).toBe('already-member');
  });
  it('app admin of one app cannot add accounts to another app, and cannot attach with the admin role', async () => {
    const s = await superadminAgent();
    await s.post('/api/admin/apps/good/accounts').send({ email: 'goodadmin@example.com', name: 'GA', password: 'another long pass', role: 'admin' }).expect(201);
    const ga = await signIn(app, 'goodadmin@example.com', 'another long pass');
    await ga.post('/api/admin/apps/other/accounts').send({ email: 'z@example.com', name: 'Z', password: 'another long pass', role: 'member' }).expect(403);
    await ga.post('/api/admin/apps/good/accounts').send({ email: 'shared@example.com', name: 'S', password: 'another long pass', role: 'admin' }).expect(403);
  });
  it('app admin cannot attach an existing account as admin: 403, and the membership stays as it was', async () => {
    const s = await superadminAgent();
    await s.post('/api/admin/apps/good/accounts').send({ email: 'gate@example.com', name: 'Gate', password: 'another long pass', role: 'admin' }).expect(201);
    const elsewhere = await s.post('/api/admin/apps/other/accounts').send({ email: 'elsewhere@example.com', name: 'E', password: 'another long pass', role: 'member' }).expect(201);
    const here = await s.post('/api/admin/apps/good/accounts').send({ email: 'here@example.com', name: 'H', password: 'another long pass', role: 'member' }).expect(201);
    const gate = await signIn(app, 'gate@example.com', 'another long pass');
    const roleIn = (slug: string, id: string) => main.db.prepare('SELECT m.role FROM member m JOIN organization o ON o.id = m.organizationId WHERE o.slug = ? AND m.userId = ?').pluck().get(slug, id) ?? null;
    for (const email of ['elsewhere@example.com', 'here@example.com']) {
      const denied = await gate.post('/api/admin/apps/good/accounts').send({ email, name: 'x', role: 'admin' }).expect(403);
      expect(denied.body.code).toBe('forbidden');
    }
    expect(roleIn('good', elsewhere.body.userId)).toBeNull();
    expect(roleIn('other', elsewhere.body.userId)).toBe('member');
    expect(roleIn('good', here.body.userId)).toBe('member');
  });
  it('lists members with anonymous count and changes roles within meta.roles', async () => {
    const { agent } = await anonymousAgent();
    const id = (await agent.get('/api/me')).body.user.id as string;
    const s = await superadminAgent();
    const res = await s.get('/api/admin/apps/good/members').expect(200);
    expect(res.body.anonymousCount).toBeGreaterThanOrEqual(1);
    await s.patch(`/api/admin/apps/good/members/${id}`).send({ role: 'wizard' }).expect(400);
    await s.patch(`/api/admin/apps/good/members/${id}`).send({ role: 'admin' }).expect(204);
  });
  it('AI panel: overrides, budget and usage', async () => {
    const s = await superadminAgent();
    await s.put('/api/admin/apps/good/ai/override').send({ task: 'echo', provider: 'openai', modelId: 'gpt-6-luna' }).expect(204);
    await s.put('/api/admin/apps/good/ai/budget').send({ monthlyUsd: 5 }).expect(204);
    await s.put('/api/admin/apps/good/ai/override').send({ task: 'nope', provider: 'openai', modelId: 'x' }).expect(400);
    const ai = await s.get('/api/admin/apps/good/ai').expect(200);
    expect(ai.body.budgetUsd).toBe(5);
    expect(ai.body.tasks.find((t: { task: string }) => t.task === 'echo')).toMatchObject({ provider: 'openai', source: 'override' });
    expect(ai.body.tasks.map((t: { task: string }) => t.task)).toContain('_safety');
  });
  it('prompts: seeded default, draft, scenario test, activate', async () => {
    const s = await superadminAgent();
    const list = await s.get('/api/admin/apps/good/prompts').expect(200);
    expect(list.body.prompts[0].versions[0]).toMatchObject({ version: 1, active: true, body: 'P1' });
    const draft = await s.post('/api/admin/apps/good/prompts/persona').send({ body: 'P2' }).expect(201);
    expect(draft.body).toMatchObject({ version: 2, active: false });
    const { result: test, logged } = await withConsoleOutput(() => s.post('/api/admin/apps/good/prompts/persona/test').send({ body: 'P2' }).expect(200));
    expect(logged).not.toContain('P2');
    expect(test.body.results).toEqual([{ scenarioId: 's1', title: 'hello', kind: 'ok', text: 'OK' }]);
    await s.post('/api/admin/apps/good/prompts/persona/activate').send({ version: 2 }).expect(204);
  });
});

describe('admin API edges', () => {
  it('signed-out callers get 401 and unknown apps 404 for the superadmin', async () => {
    const res = await request(app).get('/api/admin/apps/good/members').expect(401);
    expect(res.body).toMatchObject({ code: 'signed-out' });
    const s = await superadminAgent();
    await s.get('/api/admin/apps/nope/members').expect(404);
    await s.get('/api/admin/apps/broken/members').expect(404);
  });
  it('removes a membership but never the owner, and refuses to change the owner role', async () => {
    const { agent } = await anonymousAgent();
    const id = (await agent.get('/api/me')).body.user.id as string;
    const s = await superadminAgent();
    const ownerId = (await s.get('/api/me')).body.user.id as string;
    await s.delete(`/api/admin/apps/good/members/${id}`).expect(204);
    await agent.get('/api/a/good/ping').expect(403);
    await s.delete(`/api/admin/apps/good/members/${id}`).expect(404);
    expect((await s.patch(`/api/admin/apps/good/members/${ownerId}`).send({ role: 'member' }).expect(403)).body.code).toBe('owner');
    expect((await s.delete(`/api/admin/apps/good/members/${ownerId}`).expect(403)).body.code).toBe('owner');
  });
  it('account creation rejects an existing member with 409 and bad input with 400', async () => {
    const s = await superadminAgent();
    const taken = await s.post('/api/admin/apps/good/accounts').send({ email: 'W@example.com', name: 'Dup', password: 'another long pass', role: 'member' }).expect(409);
    expect(taken.body.code).toBe('already-member');
    await s.post('/api/admin/apps/good/accounts').send({ email: 'short@example.com', name: 'S', password: 'short', role: 'member' }).expect(400);
  });
  it('share links: list, revoke, and refuse invite-only apps', async () => {
    const s = await superadminAgent();
    const { body } = await s.post('/api/admin/apps/good/share-links').send({ label: 'temp', maxUses: null, expiresAt: '2030-01-01T00:00:00Z' }).expect(201);
    const listed = await s.get('/api/admin/apps/good/share-links').expect(200);
    expect(listed.body.links.map((l: { id: string }) => l.id)).toContain(body.id);
    await s.delete(`/api/admin/apps/good/share-links/${body.id}`).expect(204);
    await s.delete(`/api/admin/apps/good/share-links/${body.id}`).expect(404);
    await s.post('/api/admin/apps/good/share-links').send({ label: 'bad', maxUses: 0, expiresAt: null }).expect(400);
    await s.post('/api/admin/apps/other/share-links').send({ label: 'x', maxUses: 1, expiresAt: null }).expect(400);
  });
  it('share links: refuses an expiry in the past and lists the status', async () => {
    const s = await superadminAgent();
    const past = await s.post('/api/admin/apps/good/share-links').send({ label: 'old', maxUses: null, expiresAt: '2020-01-01T00:00:00Z' }).expect(400);
    expect(past.body.message).toBe('The expiry date is in the past. Pick a future date or leave it empty.');
    const { body } = await s.post('/api/admin/apps/good/share-links').send({ label: 'fresh', maxUses: null, expiresAt: null }).expect(201);
    const listed = await s.get('/api/admin/apps/good/share-links').expect(200);
    expect(listed.body.links.find((l: { id: string }) => l.id === body.id).status).toBe('active');
  });
  it('share links: an admin copies an active link URL from the public origin, never the Host header', async () => {
    const s = await superadminAgent();
    const created = await s.post('/api/admin/apps/good/share-links').send({ label: 'copy', maxUses: null, expiresAt: null }).expect(201);
    const listed = await s.get('/api/admin/apps/good/share-links').expect(200);
    expect(listed.body.links.find((l: { id: string }) => l.id === created.body.id).copyable).toBe(true);
    const res = await s.get(`/api/admin/apps/good/share-links/${created.body.id}/url`).set('Host', 'evil.example').expect(200);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.body).toEqual({ url: created.body.url });
    expect(res.body.url.startsWith('http://127.0.0.1/good/welcome#t=')).toBe(true);
  });
  it('share links: a member cannot read the URL', async () => {
    const s = await superadminAgent();
    const created = await s.post('/api/admin/apps/good/share-links').send({ label: 'private', maxUses: null, expiresAt: null }).expect(201);
    const { agent } = await anonymousAgent();
    await agent.get(`/api/admin/apps/good/share-links/${created.body.id}/url`).expect(403);
  });
  it('share links: answers 404 not-copyable for revoked, legacy, unknown and malformed ids, without logging the token', async () => {
    const s = await superadminAgent();
    const revoked = await s.post('/api/admin/apps/good/share-links').send({ label: 'gone', maxUses: null, expiresAt: null }).expect(201);
    await s.delete(`/api/admin/apps/good/share-links/${revoked.body.id}`).expect(204);
    const legacy = await s.post('/api/admin/apps/good/share-links').send({ label: 'legacy', maxUses: null, expiresAt: null }).expect(201);
    main.db.prepare('UPDATE share_link SET token_enc = NULL WHERE id = ?').run(legacy.body.id);
    const listed = await s.get('/api/admin/apps/good/share-links').expect(200);
    expect(listed.body.links.find((l: { id: string }) => l.id === legacy.body.id).copyable).toBe(false);
    const live = await s.post('/api/admin/apps/good/share-links').send({ label: 'live', maxUses: null, expiresAt: null }).expect(201);
    const { logged } = await withConsoleOutput(async () => {
      for (const id of [revoked.body.id, legacy.body.id, 'not-a-uuid', crypto.randomUUID()]) {
        const res = await s.get(`/api/admin/apps/good/share-links/${id}/url`).expect(404);
        expect(res.body.code).toBe('not-copyable');
        expect(res.body.message).toMatch(/create a new link/i);
      }
      await s.get(`/api/admin/apps/good/share-links/${live.body.id}/url`).expect(200);
    });
    expect(logged).not.toContain(live.body.url.split('#t=')[1]);
  });
  it('share links: an app admin cannot reveal another app\'s link through their own app path', async () => {
    const s = await superadminAgent();
    const foreign = createShareLink(main.db, { app: 'other', label: 'foreign', maxUses: null, expiresAt: null, createdBy: 'w' }, deriveShareLinkKey('s'.repeat(40)));
    const res = await s.get(`/api/admin/apps/good/share-links/${foreign.id}/url`).expect(404);
    expect(res.body.code).toBe('not-copyable');
    expect(JSON.stringify(res.body)).not.toContain(foreign.token);
  });
  it('share links: logs one structured line per reveal without the token or URL', async () => {
    const s = await superadminAgent();
    const created = await s.post('/api/admin/apps/good/share-links').send({ label: 'audit', maxUses: null, expiresAt: null }).expect(201);
    const token = created.body.url.split('#t=')[1] as string;
    const { logged } = await withConsoleOutput(async () => { await s.get(`/api/admin/apps/good/share-links/${created.body.id}/url`).expect(200); });
    const lines = logged.split('\n').filter((l) => l.includes('share link revealed'));
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain(created.body.id);
    expect(lines[0]).toContain('good');
    expect(logged).not.toContain(token);
    expect(logged).not.toContain('welcome#');
  });
  it('clears an override and rejects unknown prompt keys and versions', async () => {
    const s = await superadminAgent();
    await s.put('/api/admin/apps/good/ai/override').send({ task: '_safety', provider: 'gemini', modelId: 'gemini-x' }).expect(204);
    await s.delete('/api/admin/apps/good/ai/override/_safety').expect(204);
    const ai = await s.get('/api/admin/apps/good/ai').expect(200);
    expect(ai.body.tasks.find((t: { task: string }) => t.task === '_safety').source).not.toBe('override');
    await s.delete('/api/admin/apps/good/ai/override/nope').expect(400);
    await s.put('/api/admin/apps/good/ai/budget').send({ monthlyUsd: -1 }).expect(400);
    await s.post('/api/admin/apps/good/prompts/nope').send({ body: 'x' }).expect(404);
    await s.post('/api/admin/apps/good/prompts/nope/test').send({ body: 'x' }).expect(404);
    await s.post('/api/admin/apps/good/prompts/persona/activate').send({ version: 99 }).expect(404);
  });
});

describe('prompt scenario runner', () => {
  it('sends the scenario preamble between the platform safety rules and the draft persona, as a real turn does', async () => {
    const systems: string[] = [];
    const h = await boot(healthyRegistry, async (req) => { systems.push(req.system); return { text: 'OK', inputTokens: 1, outputTokens: 1, finishReason: 'stop' }; });
    const s = await superadminOf(h);
    await s.post('/api/admin/apps/good/prompts/persona/test').send({ body: 'DRAFT-PERSONA' }).expect(200);
    const task = systems.find((sys) => sys.includes('say hi')) ?? '';
    const order = [SAFETY_RULES, 'APP-SAFEGUARDS', 'DRAFT-PERSONA', 'say hi'].map((part) => task.indexOf(part));
    expect(order[0]).toBe(0);
    expect(order).toEqual([...order].sort((a, b) => a - b));
  });
});

describe('prompt scenario failures', () => {
  it('reports a safe fixed message per AiError code and never logs or returns provider text', async () => {
    const secret = 'provider echoed the hidden draft P-SECRET';
    const h = await boot(healthyRegistry, async () => { throw new Error(secret); });
    const s = await superadminOf(h);
    const { result: res, logged } = await withConsoleOutput(() => s.post('/api/admin/apps/good/prompts/persona/test').send({ body: 'P-SECRET draft' }).expect(200));
    expect(res.body.results).toEqual([{ scenarioId: 's1', title: 'hello', kind: 'error', text: 'The AI call failed. Try again; if it repeats, switch the model in Admin → AI.' }]);
    expect(JSON.stringify(res.body)).not.toMatch(/P-SECRET|provider/);
    expect(logged).not.toContain('P-SECRET');
    expect(logged).not.toContain('"hi"');

    await s.put('/api/admin/apps/good/ai/budget').send({ monthlyUsd: 0 }).expect(204);
    const budget = await s.post('/api/admin/apps/good/prompts/persona/test').send({ body: 'P2' }).expect(200);
    expect(budget.body.results[0]).toMatchObject({ kind: 'error', text: 'The AI budget for this app is used up. Raise it in Admin → AI, then run the test again.' });
  });
});

describe('superadmin user deletion', () => {
  it('deletes a user everywhere; refuses non-superadmins, superadmin targets and unknown users', async () => {
    const h = await boot(healthyRegistry);
    const { agent } = await anonymousOf(h);
    const id = (await agent.get('/api/me')).body.user.id as string;
    const s = await superadminOf(h);
    const superId = (await s.get('/api/me')).body.user.id as string;

    await request(h.app).delete(`/api/admin/users/${id}`).expect(401);
    await agent.delete(`/api/admin/users/${id}`).expect(403);
    const self = await s.delete(`/api/admin/users/${superId}`).expect(403);
    expect(self.body).toMatchObject({ code: 'superadmin' });
    await s.delete('/api/admin/users/no-such-user').expect(404);

    await s.delete(`/api/admin/users/${id}`).expect(204);
    expect(deleted).toContain(`good:${id}`);
    expect(deleted).toContain(`other:${id}`);
    await agent.get('/api/a/good/ping').expect(401);
    await s.get('/api/a/good/ping').expect(200);
  });
  it('maps an unavailable app to 503 and keeps the user', async () => {
    const { agent } = await anonymousAgent();
    const id = (await agent.get('/api/me')).body.user.id as string;
    const s = await superadminAgent();
    const res = await s.delete(`/api/admin/users/${id}`).expect(503);
    expect(res.body.code).toBe('apps-unavailable');
    expect(res.body.message).toMatch(/broken.*try again later/i);
    await agent.get('/api/a/good/ping').expect(200);
  });
  it('maps a failed app cleanup to 500 and keeps the user', async () => {
    const h = await boot(faultyDeleteRegistry);
    const { agent } = await anonymousOf(h);
    const id = (await agent.get('/api/me')).body.user.id as string;
    const s = await superadminOf(h);
    const { result: res } = await withConsoleOutput(() => s.delete(`/api/admin/users/${id}`));
    expect(res.status).toBe(500);
    expect(res.body.code).toBe('cleanup-failed');
    expect(res.body.message).toMatch(/Try again later/);
    await agent.get('/api/a/good/ping').expect(200);
  });
});

describe('password reset route', () => {
  const NEW_PASSWORD = 'brand new password';
  const addAccount = (s: Awaited<ReturnType<typeof superadminAgent>>, email: string, role: string) =>
    s.post('/api/admin/apps/good/accounts').send({ email, name: email, password: 'another long pass', role }).expect(201).then((r) => r.body.userId as string);

  it('superadmin resets a member password, then the member signs in with it and the old one gets 401', async () => {
    const s = await superadminAgent();
    const id = await addAccount(s, 'reset-member@example.com', 'member');
    await s.put(`/api/admin/apps/good/members/${id}/password`).send({ password: NEW_PASSWORD }).expect(204);
    await signIn(app, 'reset-member@example.com', NEW_PASSWORD);
    signIns += 1;
    await withConsoleOutput(() => request(app).post('/api/auth/sign-in/email').set('x-forwarded-for', `198.19.0.${signIns % 250}`)
      .send({ email: 'reset-member@example.com', password: 'another long pass' }).expect(401));
  });
  it('app admin resets a member but cannot reset another admin, and nobody resets the owner', async () => {
    const s = await superadminAgent();
    const memberId = await addAccount(s, 'rm@example.com', 'member');
    const otherAdminId = await addAccount(s, 'oa@example.com', 'admin');
    await addAccount(s, 'leader@example.com', 'admin');
    const ownerId = (await s.get('/api/me')).body.user.id as string;
    const leader = await signIn(app, 'leader@example.com', 'another long pass');
    await leader.put(`/api/admin/apps/good/members/${memberId}/password`).send({ password: NEW_PASSWORD }).expect(204);
    expect((await leader.put(`/api/admin/apps/good/members/${otherAdminId}/password`).send({ password: NEW_PASSWORD }).expect(403)).body).toEqual({ code: 'admin-only', message: 'Only the superadmin can change or remove an app admin. Ask the superadmin.' });
    await leader.put(`/api/admin/apps/good/members/${ownerId}/password`).send({ password: NEW_PASSWORD }).expect(403);
    await s.put(`/api/admin/apps/good/members/${ownerId}/password`).send({ password: NEW_PASSWORD }).expect(403);
    await s.put(`/api/admin/apps/good/members/${otherAdminId}/password`).send({ password: NEW_PASSWORD }).expect(204);
  });
  it('app admin cannot reset a person who also has access to another app', async () => {
    const s = await superadminAgent();
    await addAccount(s, 'boss@example.com', 'admin');
    const otherAdmin = await s.post('/api/admin/apps/other/accounts').send({ email: 'oadmin@example.com', name: 'OA', password: 'another long pass', role: 'admin' }).expect(201);
    const both = await s.post('/api/admin/apps/other/accounts').send({ email: 'both@example.com', name: 'B', password: 'another long pass', role: 'member' }).expect(201);
    const boss = await signIn(app, 'boss@example.com', 'another long pass');
    const attached = await boss.post('/api/admin/apps/good/accounts').send({ email: 'oadmin@example.com', name: 'x', role: 'member' }).expect(200);
    const attachedBoth = await boss.post('/api/admin/apps/good/accounts').send({ email: 'both@example.com', name: 'x', role: 'member' }).expect(200);
    for (const id of [attached.body.userId, attachedBoth.body.userId]) {
      const res = await boss.put(`/api/admin/apps/good/members/${id}/password`).send({ password: NEW_PASSWORD }).expect(403);
      expect(res.body).toEqual({ code: 'other-apps', message: 'This person also has access to other apps; ask the superadmin to reset the password.' });
    }
    expect([otherAdmin.body.userId, both.body.userId]).toEqual([attached.body.userId, attachedBoth.body.userId]);
    await s.put(`/api/admin/apps/good/members/${attached.body.userId}/password`).send({ password: NEW_PASSWORD }).expect(204);
  });
  it('marks on each member row whether the current actor may reset that password', async () => {
    const h = await boot(healthyRegistry);
    const s = await superadminOf(h);
    const add = (slug: string, email: string, role: string) =>
      s.post(`/api/admin/apps/${slug}/accounts`).send({ email, name: email, password: 'another long pass', role }).then((r) => r.body.userId as string);
    const ownerId = (await s.get('/api/me')).body.user.id as string;
    const adminId = await add('good', 'cr-admin@example.com', 'admin');
    const memberId = await add('good', 'cr-member@example.com', 'member');
    const sharedId = await add('other', 'cr-shared@example.com', 'member');
    await s.post('/api/admin/apps/good/accounts').send({ email: 'cr-shared@example.com', role: 'member' }).expect(200);
    const { agent: anon } = await anonymousOf(h);
    const anonId = (await anon.get('/api/me')).body.user.id as string;
    await s.patch(`/api/admin/apps/good/members/${anonId}`).send({ role: 'admin' }).expect(204);
    const canReset = async (agent: typeof s) => Object.fromEntries(
      ((await agent.get('/api/admin/apps/good/members').expect(200)).body.members as { userId: string; canReset: boolean }[]).map((m) => [m.userId, m.canReset]),
    );
    expect(await canReset(s)).toEqual({ [ownerId]: false, [adminId]: true, [memberId]: true, [sharedId]: true, [anonId]: false });
    const admin = await signIn(h.app, 'cr-admin@example.com', 'another long pass');
    expect(await canReset(admin)).toEqual({ [ownerId]: false, [adminId]: false, [memberId]: true, [sharedId]: false, [anonId]: false });
  });
  it('answers 400 for an anonymous user and for a short password, and 404 for a non-member', async () => {
    const { agent } = await anonymousAgent();
    const anonId = (await agent.get('/api/me')).body.user.id as string;
    const s = await superadminAgent();
    const res = await s.put(`/api/admin/apps/good/members/${anonId}/password`).send({ password: NEW_PASSWORD }).expect(400);
    expect(res.body.message).toBe('This user has no password sign-in (anonymous journal user). Nothing to reset.');
    const memberId = await addAccount(s, 'short@example.com', 'member');
    await s.put(`/api/admin/apps/good/members/${memberId}/password`).send({ password: 'short' }).expect(400);
    await s.put('/api/admin/apps/good/members/ghost/password').send({ password: NEW_PASSWORD }).expect(404);
  });
});
