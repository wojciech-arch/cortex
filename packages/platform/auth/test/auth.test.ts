import { describe, expect, it, vi } from 'vitest';
import { createMemberAccount, createSuperadmin, ensureAppOrganizations, findSuperadminId, getAppRole, getOrganizationId, roleSatisfies, deleteUserEverywhere } from '../src';
import { makeAuth } from './helpers';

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
