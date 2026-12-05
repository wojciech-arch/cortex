import { betterAuth } from 'better-auth';
import { admin, organization } from 'better-auth/plugins';
import { getMigrations } from 'better-auth/db/migration';
import type { Locale } from '@cortex/platform-core';
import { runMigrations, type Db } from '@cortex/platform-db';
import { authMigrations } from './migrations';
import { phraseAccess } from './phrase/plugin';

export interface CreateAuthOptions {
  db: Db;
  secret: string;
  baseURL: string;
  pepper: string;
  wordlists: Record<Locale, readonly string[]>;
  /** Origins trusted besides baseURL; the host passes the Vite dev origin outside production. */
  trustedOrigins?: string[];
}

export function createAuth(opts: CreateAuthOptions) {
  const auth = betterAuth({
    database: opts.db,
    secret: opts.secret,
    baseURL: opts.baseURL,
    trustedOrigins: opts.trustedOrigins ?? [],
    emailAndPassword: { enabled: true, disableSignUp: true, minPasswordLength: 12 },
    // Better Auth turns both checks off by default when NODE_ENV=test; pin them on so tests exercise production behaviour.
    advanced: { disableOriginCheck: false, disableCSRFCheck: false },
    plugins: [
      admin(),
      // The plugin caps organizations at 100 members by default; link-phrase apps add one member per anonymous reader.
      organization({ allowUserToCreateOrganization: false, membershipLimit: Number.POSITIVE_INFINITY }),
      phraseAccess({
        db: opts.db,
        pepper: opts.pepper,
        wordlists: opts.wordlists,
        addMember: async (userId, organizationId) => {
          await auth.api.addMember({ body: { userId, organizationId, role: 'member' } });
        },
      }),
    ],
  });
  return auth;
}

export type CortexAuth = ReturnType<typeof createAuth>;

export async function migratePlatformAuth(auth: CortexAuth, db: Db): Promise<void> {
  const { runMigrations: runBetterAuth } = await getMigrations(auth.options);
  await runBetterAuth();
  runMigrations(db, authMigrations);
}
