import { describe, expect, it, vi } from 'vitest';
import { setUserPassword, verifyUserPassword, addExistingUserToApp, createMemberAccount, createSuperadmin, ensureAppOrganizations, findSuperadminId, getAppRole, getOrganizationId, roleSatisfies, deleteUserEverywhere } from '../src';
import { httpRequest, makeAuth, sessionCookie } from './helpers';

describe('superadmin and organizations', () => {
  it('creates a superadmin who can sign in with email + password', async () => {
    const { auth, db } = await makeAuth();
    const { userId } = await createSuperadmin(auth, db, { email: 'w@example.com', name: 'W', password: 'correct horse battery' });
    expect(findSuperadminId(db)).toBe(userId);
    const res = await auth.api.signInEmail({ body: { email: 'w@example.com', password: 'correct horse battery' }, asResponse: true });
    expect(res.status).toBe(200);
  });
  it('refuses a second superadmin via the bootstrap helper', async () => {
    const { auth, db } = await makeAuth();
    await createSuperadmin(auth, db, { email: 'a@example.com', name: 'A', password: 'correct horse battery' });
    await expect(createSuperadmin(auth, db, { email: 'b@example.com', name: 'B', password: 'correct horse battery' })).rejects.toThrow(/already exists/);
  });
  it('accepts sign-in from a trusted extra origin and rejects others', async () => {
    const { auth, db } = await makeAuth({ trustedOrigins: ['http://localhost:5173'] });
    await createSuperadmin(auth, db, { email: 'w@example.com', name: 'W', password: 'correct horse battery' });
    const signIn = (origin: string) => auth.handler(new Request('http://localhost:3101/api/auth/sign-in/email', {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin },
      body: JSON.stringify({ email: 'w@example.com', password: 'correct horse battery' }),
    }));
    expect((await signIn('http://localhost:5173')).status).toBe(200);
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      expect((await signIn('http://evil.example')).status).toBe(403);
      expect(logged).toHaveBeenCalledWith(expect.stringContaining('Invalid origin: http://evil.example'));
    } finally {
      logged.mockRestore();
    }
  });
  it('creates one organization per app, owned by the superadmin', async () => {
    const { auth, db } = await makeAuth();
    const { userId } = await createSuperadmin(auth, db, { email: 'w@example.com', name: 'W', password: 'correct horse battery' });
    await ensureAppOrganizations(auth, db, [{ slug: 'aporia', name: 'Aporia' }]);
    await ensureAppOrganizations(auth, db, [{ slug: 'aporia', name: 'Aporia' }]);
    expect(getOrganizationId(db, 'aporia')).not.toBeNull();
    expect(getAppRole(db, 'aporia', userId)).toBe('owner');
  });
  it('creates a member account with an app role, and deletes it everywhere', async () => {
    const { auth, db } = await makeAuth();
    await createSuperadmin(auth, db, { email: 'w@example.com', name: 'W', password: 'correct horse battery' });
    await ensureAppOrganizations(auth, db, [{ slug: 'aporia', name: 'Aporia' }]);
    const { userId } = await createMemberAccount(auth, db, { email: 'author@example.com', name: 'Author', password: 'another long pass', appSlug: 'aporia', role: 'admin' });
    expect(getAppRole(db, 'aporia', userId)).toBe('admin');
    await deleteUserEverywhere(auth, db, userId);
    expect(getAppRole(db, 'aporia', userId)).toBeNull();
    expect(db.prepare('SELECT count(*) FROM user WHERE id = ?').pluck().get(userId)).toBe(0);
  });
  it('lets an app organization grow past the plugin default of 100 members', async () => {
    const { auth, db } = await makeAuth();
    await createSuperadmin(auth, db, { email: 'w@example.com', name: 'W', password: 'correct horse battery' });
    await ensureAppOrganizations(auth, db, [{ slug: 'aporia', name: 'Aporia' }]);
    const organizationId = getOrganizationId(db, 'aporia');
    if (!organizationId) throw new Error('organization missing');
    const ctx = await auth.$context;
    for (let i = 0; i < 101; i++) {
      const user = await ctx.internalAdapter.createUser({ email: `reader${i}@example.com`, name: `R${i}` }, { method: 'admin' });
      await auth.api.addMember({ body: { userId: user.id, organizationId, role: 'member' } });
    }
    expect(db.prepare('SELECT count(*) FROM member WHERE organizationId = ?').pluck().get(organizationId)).toBe(102);
    const headers = new Headers({ cookie: await sessionCookie(auth, 'w@example.com', 'correct horse battery') });
    const listed = await auth.api.listMembers({ query: { organizationId }, headers });
    expect(listed.total).toBe(102);
    expect(listed.members).toHaveLength(102);
  });
  it('removes a user whose password link fails, so the bootstrap can be retried', async () => {
    const { auth, db } = await makeAuth();
    const ctx = await auth.$context;
    const link = vi.spyOn(ctx.internalAdapter, 'linkAccount').mockRejectedValueOnce(new Error('disk full'));
    await expect(createSuperadmin(auth, db, { email: 'w@example.com', name: 'W', password: 'correct horse battery' })).rejects.toThrow(/disk full/);
    expect(db.prepare('SELECT count(*) FROM user').pluck().get()).toBe(0);
    link.mockRestore();
    const { userId } = await createSuperadmin(auth, db, { email: 'w@example.com', name: 'W', password: 'correct horse battery' });
    expect(findSuperadminId(db)).toBe(userId);
  });
});

describe('organization HTTP routes', () => {
  async function appAdmin() {
    const { auth, db } = await makeAuth();
    await createSuperadmin(auth, db, { email: 'w@example.com', name: 'W', password: 'correct horse battery' });
    await ensureAppOrganizations(auth, db, [{ slug: 'aporia', name: 'Aporia' }]);
    await createMemberAccount(auth, db, { email: 'author@example.com', name: 'Author', password: 'another long pass', appSlug: 'aporia', role: 'admin' });
    const organizationId = getOrganizationId(db, 'aporia');
    if (!organizationId) throw new Error('organization missing');
    return { auth, db, organizationId, cookie: await sessionCookie(auth, 'author@example.com', 'another long pass') };
  }
  it('does not let an app admin rename the organization slug over HTTP', async () => {
    const { auth, db, organizationId, cookie } = await appAdmin();
    const res = await httpRequest(auth, '/organization/update', { method: 'POST', cookie, body: { organizationId, data: { slug: 'hijack' } } });
    expect(res.status).toBe(404);
    expect(getOrganizationId(db, 'aporia')).toBe(organizationId);
  });
  it('does not let a member read the full organization (member emails) over HTTP', async () => {
    const { auth, organizationId, cookie } = await appAdmin();
    const res = await httpRequest(auth, `/organization/get-full-organization?organizationId=${organizationId}`, { cookie });
    expect(res.status).toBe(404);
  });
  it('blocks path variants of a disabled route', async () => {
    const { auth, organizationId, cookie } = await appAdmin();
    for (const path of ['/organization/update/', '/Organization/update', '//organization/update', '/organization/./update', '/organization/%75pdate']) {
      const res = await httpRequest(auth, path, { method: 'POST', cookie, body: { organizationId, data: { slug: 'hijack' } } });
      expect([403, 404], path).toContain(res.status);
    }
  });
  it('keeps non-organization routes and server-side organization calls working', async () => {
    const { auth, organizationId, cookie } = await appAdmin();
    expect((await httpRequest(auth, '/get-session', { cookie })).status).toBe(200);
    const full = await auth.api.getFullOrganization({ query: { organizationId }, headers: new Headers({ cookie }) });
    expect(full?.slug).toBe('aporia');
  });
});

describe('addExistingUserToApp', () => {
  async function withTwoApps() {
    const { auth, db } = await makeAuth();
    await createSuperadmin(auth, db, { email: 'w@example.com', name: 'W', password: 'correct horse battery' });
    await ensureAppOrganizations(auth, db, [{ slug: 'aporia', name: 'Aporia' }, { slug: 'other', name: 'Other' }]);
    const { userId } = await createMemberAccount(auth, db, { email: 'author@example.com', name: 'Author', password: 'another long pass', appSlug: 'aporia', role: 'member' });
    return { db, userId };
  }
  it('attaches an existing user (case-insensitive email) with the given role', async () => {
    const { db, userId } = await withTwoApps();
    expect(await addExistingUserToApp(db, { email: 'AUTHOR@example.com', appSlug: 'other', role: 'member' })).toEqual({ userId, created: false });
    expect(getAppRole(db, 'other', userId)).toBe('member');
  });
  it('refuses a user who is already a member, naming the app', async () => {
    const { db } = await withTwoApps();
    await expect(addExistingUserToApp(db, { email: 'author@example.com', appSlug: 'aporia', role: 'member' })).rejects.toThrow(/already a member of aporia/);
  });
  it('refuses an app without an organization and an unknown email', async () => {
    const { db } = await withTwoApps();
    await expect(addExistingUserToApp(db, { email: 'author@example.com', appSlug: 'nope', role: 'member' })).rejects.toThrow(/No organization/);
    await expect(addExistingUserToApp(db, { email: 'ghost@example.com', appSlug: 'other', role: 'member' })).rejects.toThrow(/No user/);
  });
});

describe('createMemberAccount input', () => {
  async function withApp() {
    const { auth, db } = await makeAuth();
    await createSuperadmin(auth, db, { email: 'w@example.com', name: 'W', password: 'correct horse battery' });
    await ensureAppOrganizations(auth, db, [{ slug: 'aporia', name: 'Aporia' }]);
    return { auth, db };
  }
  const account = { email: 'author@example.com', name: 'Author', password: 'another long pass', appSlug: 'aporia' };
  it('accepts a custom app role', async () => {
    const { auth, db } = await withApp();
    const { userId } = await createMemberAccount(auth, db, { ...account, role: 'editor' });
    expect(getAppRole(db, 'aporia', userId)).toBe('editor');
  });
  it.each(['owner', 'admin,owner', ' admin'])('rejects role %j without creating a user', async (role) => {
    const { auth, db } = await withApp();
    const err = await createMemberAccount(auth, db, { ...account, role }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(Error);
    expect((err as Error).message).toMatch(/role/i);
    expect((err as Error).message).not.toContain('author@example.com');
    expect(db.prepare('SELECT count(*) FROM user').pluck().get()).toBe(1);
  });
  it('rejects a malformed email and a blank name with messages that omit the email', async () => {
    const { auth, db } = await withApp();
    await expect(createMemberAccount(auth, db, { ...account, email: 'not-an-email', role: 'member' })).rejects.toThrow(/valid email/i);
    const err = await createMemberAccount(auth, db, { ...account, name: '   ', role: 'member' }).catch((e: unknown) => e);
    expect((err as Error).message).toMatch(/name/i);
    expect((err as Error).message).not.toContain('author@example.com');
  });
});

describe('rate limiting', () => {
  it('limits HTTP sign-in attempts even outside production, per auth instance', async () => {
    const { auth, db } = await makeAuth();
    await createSuperadmin(auth, db, { email: 'w@example.com', name: 'W', password: 'correct horse battery' });
    const attempt = () => httpRequest(auth, '/sign-in/email', { method: 'POST', body: { email: 'w@example.com', password: 'wrong password here' } });
    const warned = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      for (let i = 0; i < 3; i++) expect((await attempt()).status).toBe(401);
      expect((await attempt()).status).toBe(429);
      expect(warned).toHaveBeenCalledTimes(3);
    } finally {
      warned.mockRestore();
    }
    const fresh = await makeAuth();
    await createSuperadmin(fresh.auth, fresh.db, { email: 'w@example.com', name: 'W', password: 'correct horse battery' });
    expect((await httpRequest(fresh.auth, '/sign-in/email', { method: 'POST', body: { email: 'w@example.com', password: 'correct horse battery' } })).status).toBe(200);
  });
});

describe('roleSatisfies', () => {
  it('orders owner > admin > member; custom roles match exactly or by admin', () => {
    expect(roleSatisfies('owner', 'admin')).toBe(true);
    expect(roleSatisfies('admin', 'member')).toBe(true);
    expect(roleSatisfies('member', 'admin')).toBe(false);
    expect(roleSatisfies('editor', 'editor')).toBe(true);
    expect(roleSatisfies('admin', 'editor')).toBe(true);
    expect(roleSatisfies('member', 'editor')).toBe(false);
    expect(roleSatisfies(null, 'member')).toBe(false);
  });
});

describe('setUserPassword', () => {
  async function withMember() {
    const { auth, db } = await makeAuth();
    await createSuperadmin(auth, db, { email: 'w@example.com', name: 'W', password: 'correct horse battery' });
    await ensureAppOrganizations(auth, db, [{ slug: 'aporia', name: 'Aporia' }]);
    const { userId } = await createMemberAccount(auth, db, { email: 'author@example.com', name: 'Author', password: 'another long pass', appSlug: 'aporia', role: 'member' });
    return { auth, userId };
  }
  it('replaces the password, signs the old one out and ends existing sessions', async () => {
    const { auth, userId } = await withMember();
    await sessionCookie(auth, 'author@example.com', 'another long pass');
    await setUserPassword(auth, userId, 'brand new password');
    const ctx = await auth.$context;
    expect(await ctx.internalAdapter.listSessions(userId)).toHaveLength(0);
    await expect(sessionCookie(auth, 'author@example.com', 'another long pass')).rejects.toThrow(/401/);
    await expect(sessionCookie(auth, 'author@example.com', 'brand new password')).resolves.toContain('=');
  });
  it('verifies the stored password without opening a session, so a reset leaves the person signed out', async () => {
    const { auth, userId } = await withMember();
    await setUserPassword(auth, userId, 'brand new password');
    expect(await verifyUserPassword(auth, userId, 'brand new password')).toBe(true);
    expect(await verifyUserPassword(auth, userId, 'another long pass')).toBe(false);
    const ctx = await auth.$context;
    expect(await ctx.internalAdapter.listSessions(userId)).toHaveLength(0);
  });
  it('reports false for a user without a credential account', async () => {
    const { auth } = await withMember();
    const ctx = await auth.$context;
    const anon = await ctx.internalAdapter.createUser({ email: 'anon2@example.com', name: 'Anon', emailVerified: true, role: 'user' }, { method: 'admin' });
    expect(await verifyUserPassword(auth, anon.id, 'brand new password')).toBe(false);
  });
  it('rejects a password shorter than 12 characters and leaves the old one working', async () => {
    const { auth, userId } = await withMember();
    await expect(setUserPassword(auth, userId, 'short')).rejects.toThrow(/at least 12/);
    await expect(sessionCookie(auth, 'author@example.com', 'another long pass')).resolves.toContain('=');
  });
  it('refuses a user without a credential account, with a hint', async () => {
    const { auth } = await withMember();
    const ctx = await auth.$context;
    const anon = await ctx.internalAdapter.createUser({ email: 'anon@example.com', name: 'Anon', emailVerified: true, role: 'user' }, { method: 'admin' });
    await expect(setUserPassword(auth, anon.id, 'brand new password')).rejects.toThrow('This user has no password sign-in (anonymous journal user). Nothing to reset.');
  });
});
