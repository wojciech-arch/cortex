import { betterAuth } from 'better-auth';
import { admin, organization } from 'better-auth/plugins';
import { getMigrations } from 'better-auth/db/migration';
import type { Locale } from '@cortex/platform-core';
import { runMigrations, type Db } from '@cortex/platform-db';
import { authMigrations } from './migrations';
import { CLIENT_IP_HEADER, phraseAccess } from './phrase/plugin';

export interface CreateAuthOptions {
  db: Db;
  secret: string;
  baseURL: string;
  pepper: string;
  wordlists: Record<Locale, readonly string[]>;
  /** Origins trusted besides baseURL; the host passes the Vite dev origin outside production. */
  trustedOrigins?: string[];
}

const SESSION_EXPIRES_IN_S = 60 * 24 * 60 * 60;
const SESSION_UPDATE_AGE_S = 24 * 60 * 60;

export function createAuth(opts: CreateAuthOptions) {
  // The plugin caps organizations at 100 members by default; link-phrase apps add one member per anonymous reader.
  // MAX_SAFE_INTEGER, not Infinity: the limit is bound as a SQL LIMIT, which rejects Infinity.
  const organizationPlugin = organization({ allowUserToCreateOrganization: false, membershipLimit: Number.MAX_SAFE_INTEGER });
  // The platform manages organizations only from server code (auth.api.*, which disabledPaths does not affect) and its own
  // admin routes. Over HTTP the plugin would let app admins rename slugs and any member read every member's email.
  const organizationHttpPaths = Object.values(organizationPlugin.endpoints).flatMap((endpoint) =>
    typeof endpoint.path === 'string' ? [endpoint.path] : [],
  );
  const auth = betterAuth({
    database: opts.db,
    secret: opts.secret,
    baseURL: opts.baseURL,
    trustedOrigins: opts.trustedOrigins ?? [],
    emailAndPassword: { enabled: true, disableSignUp: true, minPasswordLength: 12 },
    // The phrase is the only credential of anonymous users, so a weekly visitor must stay signed in on their own device.
    // The host forwards the refreshed cookie that getSession issues once a session is older than updateAge.
    session: { expiresIn: SESSION_EXPIRES_IN_S, updateAge: SESSION_UPDATE_AGE_S },
    // Better Auth turns both checks off by default when NODE_ENV=test; pin them on so tests exercise production behaviour.
    // The host overwrites CLIENT_IP_HEADER with Express req.ip (trust proxy: loopback), so this limiter and the phrase
    // restore limiter share one trusted client-IP source; the default x-forwarded-for is client-controlled.
    advanced: { disableOriginCheck: false, disableCSRFCheck: false, ipAddress: { ipAddressHeaders: [CLIENT_IP_HEADER] } },
    // Off by default outside production. Database storage keeps counters per platform DB and across restarts,
    // where the memory store is one module-level map shared by every instance in the process.
    rateLimit: { enabled: true, storage: 'database' },
    disabledPaths: organizationHttpPaths,
    plugins: [
      admin(),
      organizationPlugin,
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
