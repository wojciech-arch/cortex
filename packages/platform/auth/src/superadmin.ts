import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { Db } from '@cortex/platform-db';
import type { CortexAuth } from './auth';
import { findSuperadminId, getAppRole, getOrganizationId } from './app-roles';

interface AccountInput { email: string; name: string; password: string }

const accountSchema = z.object({
  email: z.string().email('Enter a valid email address (name@example.com).'),
  name: z.string().trim().min(1, 'Enter a name; it cannot be blank.'),
  password: z.string().min(12, 'Password must be at least 12 characters.'),
});

// Stored verbatim in member.role; Better Auth reads that column as a comma-separated list, and owner is reserved for the superadmin.
const appRoleSchema = z
  .string()
  .regex(/^[a-z][a-z0-9-]{1,30}$/, 'Role must be 2-31 characters: lowercase letters, digits or "-", starting with a letter (e.g. "editor").')
  .refine((role) => role !== 'owner', 'Role "owner" is reserved for the superadmin; pick one of the app\'s roles such as "admin" or "member".');

export class AlreadyMemberError extends Error {
  override readonly name = 'AlreadyMemberError';
}

export class NoCredentialAccountError extends Error {
  override readonly name = 'NoCredentialAccountError';
}

function parseOrThrow<T>(schema: z.ZodType<T>, value: unknown): T {
  const parsed = schema.safeParse(value);
  if (!parsed.success) throw new Error(parsed.error.issues.map((issue) => issue.message).join(' '));
  return parsed.data;
}

async function createCredentialUser(auth: CortexAuth, input: AccountInput, role: 'admin' | 'user'): Promise<string> {
  const account = parseOrThrow(accountSchema, input);
  const ctx = await auth.$context;
  const existing = await ctx.internalAdapter.findUserByEmail(account.email);
  if (existing) throw new Error('A user with this email already exists. Use a different email or delete that user first.');
  const hash = await ctx.password.hash(account.password);
  const user = await ctx.internalAdapter.createUser({ email: account.email, name: account.name, emailVerified: true, role }, { method: 'admin' });
  // Kysely runs these writes asynchronously, so a better-sqlite3 transaction cannot span them; undo the user instead.
  // A user without a credential would otherwise block the retry ("already exists").
  try {
    await ctx.internalAdapter.linkAccount({ userId: user.id, providerId: 'credential', accountId: user.id, password: hash });
  } catch (err) {
    try {
      await ctx.internalAdapter.deleteUser(user.id);
    } catch (cleanupErr) {
      throw new Error(`Saving the password failed and user ${user.id} could not be removed. Delete it with deleteUserEverywhere, then retry.`, { cause: new AggregateError([err, cleanupErr]) });
    }
    throw err;
  }
  return user.id;
}

export async function createSuperadmin(auth: CortexAuth, db: Db, input: AccountInput): Promise<{ userId: string }> {
  if (findSuperadminId(db)) throw new Error('A superadmin already exists. Sign in with that account and create other admins from the admin page.');
  return { userId: await createCredentialUser(auth, input, 'admin') };
}

export async function createMemberAccount(
  auth: CortexAuth, db: Db, input: AccountInput & { appSlug: string; role: string },
): Promise<{ userId: string }> {
  const role = parseOrThrow(appRoleSchema, input.role);
  const organizationId = getOrganizationId(db, input.appSlug);
  if (!organizationId) throw new Error(`App "${input.appSlug}" has no organization yet. Restart the host after creating the superadmin.`);
  const userId = await createCredentialUser(auth, input, 'user');
  // auth.api.addMember types `role` as the plugin's built-in roles only, while app manifests declare custom roles.
  const ctx = await auth.$context;
  await ctx.adapter.create({ model: 'member', data: { organizationId, userId, role, createdAt: new Date() } });
  return { userId };
}

export async function addExistingUserToApp(
  db: Db, input: { email: string; appSlug: string; role: string },
): Promise<{ userId: string; created: false }> {
  const role = parseOrThrow(appRoleSchema, input.role);
  const organizationId = getOrganizationId(db, input.appSlug);
  if (!organizationId) throw new Error(`No organization for app "${input.appSlug}". Restart the host after creating the superadmin.`);
  const userId = db.prepare('SELECT id FROM user WHERE lower(email) = lower(?)').pluck().get(input.email);
  if (typeof userId !== 'string') throw new Error(`No user with email ${input.email}. Create the account instead.`);
  if (getAppRole(db, input.appSlug, userId) !== null) throw new AlreadyMemberError(`${input.email} is already a member of ${input.appSlug}. Change their role from the member list instead.`);
  db.prepare('INSERT INTO member (id, organizationId, userId, role, createdAt) VALUES (?, ?, ?, ?, ?)')
    .run(randomUUID(), organizationId, userId, role, new Date().toISOString());
  return { userId, created: false };
}

export async function setUserPassword(auth: CortexAuth, userId: string, password: string): Promise<void> {
  const valid = parseOrThrow(accountSchema.shape.password, password);
  const ctx = await auth.$context;
  const accounts = await ctx.internalAdapter.findAccounts(userId);
  if (!accounts.some((account) => account.providerId === 'credential')) {
    throw new NoCredentialAccountError('This user has no password sign-in (anonymous journal user). Nothing to reset.');
  }
  await ctx.internalAdapter.updatePassword(userId, await ctx.password.hash(valid));
  await ctx.internalAdapter.deleteUserSessions(userId);
}

/** Checks a password against the stored hash without signing in, so no session is created. */
export async function verifyUserPassword(auth: CortexAuth, userId: string, password: string): Promise<boolean> {
  const ctx = await auth.$context;
  const accounts = await ctx.internalAdapter.findAccounts(userId);
  const hash = accounts.find((account) => account.providerId === 'credential')?.password;
  return typeof hash === 'string' && hash.length > 0 && ctx.password.verify({ hash, password });
}

export async function deleteUserEverywhere(auth: CortexAuth, db: Db, userId: string): Promise<void> {
  const ctx = await auth.$context;
  db.prepare('DELETE FROM member WHERE userId = ?').run(userId);
  db.prepare('DELETE FROM phrase_credential WHERE user_id = ?').run(userId);
  await ctx.internalAdapter.deleteUserSessions(userId);
  await ctx.internalAdapter.deleteUser(userId);
}
