import { describe, expect, it, vi } from 'vitest';
import { createSuperadmin, ensureAppOrganizations, getAppRole, isAnonymousUser, verifyPhraseForUser } from '../src';
import { deriveShareLinkKey } from '../src/phrase/share-link-crypto';
import { createShareLink } from '../src/phrase/share-links';
import { CLIENT_IP_HEADER } from '../src/phrase/plugin';
import { BASE_ORIGIN, TEST_WORDS, makeAuth } from './helpers';

const PEPPER = 'p'.repeat(40);

async function setup(wordlists?: typeof TEST_WORDS) {
  const { auth, db } = await makeAuth(wordlists ? { wordlists } : {});
  await createSuperadmin(auth, db, { email: 'w@example.com', name: 'W', password: 'correct horse battery' });
  await ensureAppOrganizations(auth, db, [{ slug: 'aporia', name: 'Aporia' }]);
  const { token } = createShareLink(db, { app: 'aporia', label: 'beta', maxUses: 2, expiresAt: null, createdBy: 'w' }, deriveShareLinkKey('s'.repeat(40)));
  const post = (path: string, body: unknown, ip = '1.1.1.1', cookie?: string) =>
    auth.handler(new Request(`${BASE_ORIGIN}/api/auth${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: BASE_ORIGIN, [CLIENT_IP_HEADER]: ip, ...(cookie ? { cookie } : {}) },
      body: JSON.stringify(body),
    }));
  return { auth, db, token, post };
}

describe('phrase plugin', () => {
  it('join creates an anonymous member, returns a phrase and sets a session cookie', async () => {
    const { db, token, post } = await setup();
    const res = await post('/phrase/join', { token, locale: 'pl' });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { phrase: string; app: string };
    expect(body.app).toBe('aporia');
    expect(body.phrase.split('-')).toHaveLength(5);
    expect(res.headers.get('set-cookie')).toMatch(/session_token/);
    const userId = db.prepare('SELECT user_id FROM phrase_credential').pluck().get() as string;
    expect(isAnonymousUser(db, userId)).toBe(true);
    expect(getAppRole(db, 'aporia', userId)).toBe('member');
  });
  it('join with a session that already belongs to the link app answers 409 without consuming the link', async () => {
    const { db, token, post } = await setup();
    const first = await post('/phrase/join', { token, locale: 'pl' });
    const cookie = first.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
    const again = await post('/phrase/join', { token, locale: 'pl' }, '1.1.1.1', cookie);
    expect(again.status).toBe(409);
    expect(await again.json()).toMatchObject({ code: 'already-joined' });
    expect(db.prepare('SELECT uses FROM share_link').pluck().get()).toBe(1);
    expect(db.prepare('SELECT COUNT(*) FROM phrase_credential').pluck().get()).toBe(1);
  });
  it('stores only the HMAC lookup, never the phrase', async () => {
    const { db, token, post } = await setup();
    const { phrase } = (await (await post('/phrase/join', { token, locale: 'en' })).json()) as { phrase: string };
    const row = db.prepare('SELECT * FROM phrase_credential').get() as Record<string, unknown>;
    expect(JSON.stringify(row)).not.toContain(phrase);
    expect(row['lookup']).toMatch(/^[0-9a-f]{64}$/);
    expect(row['locale']).toBe('en');
    expect(verifyPhraseForUser(db, PEPPER, row['user_id'] as string, phrase.toUpperCase())).toBe(true);
    expect(verifyPhraseForUser(db, PEPPER, row['user_id'] as string, 'a-b-c-d-e')).toBe(false);
  });
  it('restores a phrase with diacritics typed without them and with en or em dashes', async () => {
    const pl = ['żaba', 'sól', 'łódź', 'gęś', 'źdźbło', 'ćma', 'ńaa', 'óśka'];
    const suffix = (n: number) => String.fromCharCode(97 + (n % 26), 97 + Math.floor(n / 26));
    const { token, post } = await setup({ pl: Array.from({ length: 2048 }, (_, i) => `${pl[i % pl.length]}${suffix(Math.floor(i / pl.length))}`), en: Array.from({ length: 2048 }, (_, i) => `word${i}`) });
    const { phrase } = (await (await post('/phrase/join', { token, locale: 'pl' })).json()) as { phrase: string };
    expect(phrase).toMatch(/[żółęśźćń]/);
    const typed = phrase.normalize('NFD').replace(/\p{M}/gu, '').replace(/ł/g, 'l').split('-').join(' – ').replace(' – ', '—').toUpperCase();
    expect(typed).not.toMatch(/[żółęśźćń]/i);
    const res = await post('/phrase/restore', { phrase: typed });
    expect(res.status).toBe(200);
  });
  it('restore accepts the phrase in messy form', async () => {
    const { token, post } = await setup();
    const { phrase } = (await (await post('/phrase/join', { token, locale: 'pl' })).json()) as { phrase: string };
    const messy = `  ${phrase.toUpperCase().replaceAll('-', '  ')} `;
    const res = await post('/phrase/restore', { phrase: messy });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(res.headers.get('set-cookie')).toMatch(/session_token/);
  });
  it('maps link problems to codes', async () => {
    const { post } = await setup();
    const res = await post('/phrase/join', { token: 'nope-nope-nope', locale: 'pl' });
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ code: 'link-invalid' });
  });
  it('stops joining once the link is used up', async () => {
    const { token, post } = await setup();
    for (let i = 0; i < 2; i++) expect((await post('/phrase/join', { token, locale: 'pl' })).status).toBe(200);
    const res = await post('/phrase/join', { token, locale: 'pl' });
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ code: 'link-exhausted' });
  });
  it('rejects a malformed body', async () => {
    const { token, post } = await setup();
    const res = await post('/phrase/join', { token, locale: 'de' });
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ code: 'bad-request' });
  });
  it('removes the anonymous user when join fails after creating it', async () => {
    const { auth, db, token, post } = await setup();
    const ctx = await auth.$context;
    const users = () => db.prepare('SELECT count(*) FROM user').pluck().get();
    const before = users();
    const createSession = vi.spyOn(ctx.internalAdapter, 'createSession').mockRejectedValueOnce(new Error('disk full'));
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      expect((await post('/phrase/join', { token, locale: 'pl' })).status).toBe(500);
    } finally {
      createSession.mockRestore();
      logged.mockRestore();
    }
    expect(users()).toBe(before);
    expect(db.prepare('SELECT count(*) FROM phrase_credential').pluck().get()).toBe(0);
    expect(db.prepare("SELECT count(*) FROM member WHERE role = 'member'").pluck().get()).toBe(0);
  });
  it('rate-limits failed restores per IP', async () => {
    const { post } = await setup();
    for (let i = 0; i < 5; i++) expect((await post('/phrase/restore', { phrase: 'a-b-c-d-e' }, '9.9.9.9')).status).toBe(401);
    const blocked = await post('/phrase/restore', { phrase: 'a-b-c-d-e' }, '9.9.9.9');
    expect(blocked.status).toBe(429);
    expect(await blocked.json()).toMatchObject({ code: 'too-many-attempts' });
    expect((await post('/phrase/restore', { phrase: 'a-b-c-d-e' }, '8.8.8.8')).status).toBe(401);
  });
});
