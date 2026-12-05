import type { Db } from '@cortex/platform-db';
import type { CortexAuth } from './auth';
import { findSuperadminId, getOrganizationId } from './app-roles';

interface AccountInput { email: string; name: string; password: string }

async function createCredentialUser(auth: CortexAuth, input: AccountInput, role: 'admin' | 'user'): Promise<string> {
  if (input.password.length < 12) throw new Error('Password must be at least 12 characters.');
  const ctx = await auth.$context;
  const existing = await ctx.internalAdapter.findUserByEmail(input.email);
  if (existing) throw new Error(`A user with email ${input.email} already exists. Use a different email or delete that user first.`);
  const hash = await ctx.password.hash(input.password);
  const user = await ctx.internalAdapter.createUser({ email: input.email, name: input.name, emailVerified: true, role }, { method: 'admin' });
  await ctx.internalAdapter.linkAccount({ userId: user.id, providerId: 'credential', accountId: user.id, password: hash });
  return user.id;
}

export async function createSuperadmin(auth: CortexAuth, db: Db, input: AccountInput): Promise<{ userId: string }> {
  if (findSuperadminId(db)) throw new Error('A superadmin already exists. Sign in with that account and create other admins from the admin page.');
  return { userId: await createCredentialUser(auth, input, 'admin') };
}

export async function createMemberAccount(
  auth: CortexAuth, db: Db, input: AccountInput & { appSlug: string; role: string },
): Promise<{ userId: string }> {
  const organizationId = getOrganizationId(db, input.appSlug);
  if (!organizationId) throw new Error(`App "${input.appSlug}" has no organization yet. Restart the host after creating the superadmin.`);
  const userId = await createCredentialUser(auth, input, 'user');
  // auth.api.addMember types `role` as the plugin's built-in roles only, while app manifests declare custom roles.
  const ctx = await auth.$context;
  await ctx.adapter.create({ model: 'member', data: { organizationId, userId, role: input.role, createdAt: new Date() } });
  return { userId };
}

export async function deleteUserEverywhere(auth: CortexAuth, db: Db, userId: string): Promise<void> {
  const ctx = await auth.$context;
  db.prepare('DELETE FROM member WHERE userId = ?').run(userId);
  db.prepare('DELETE FROM phrase_credential WHERE user_id = ?').run(userId);
  await ctx.internalAdapter.deleteUserSessions(userId);
  await ctx.internalAdapter.deleteUser(userId);
}
