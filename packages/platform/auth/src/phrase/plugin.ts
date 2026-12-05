import { randomUUID } from 'node:crypto';
import type { BetterAuthPlugin } from 'better-auth';
import { APIError, createAuthEndpoint, getSessionFromCtx } from 'better-auth/api';
import { setSessionCookie } from 'better-auth/cookies';
import { z } from 'zod';
import { LOCALES, type Locale } from '@cortex/platform-core';
import type { Db } from '@cortex/platform-db';
import { createFailureLimiter } from './rate-limit';
import { consumeShareLink, peekShareLinkApp } from './share-links';
import { generatePhrase, normalizePhrase, phraseLookup } from './words';

export interface PhraseAccessOptions {
  db: Db;
  pepper: string;
  wordlists: Record<Locale, readonly string[]>;
  addMember: (userId: string, organizationId: string) => Promise<void>;
}

/** Set by the host from Express `req.ip` (trust proxy: loopback); any client-sent value is overwritten. */
export const CLIENT_IP_HEADER = 'x-cortex-client-ip';

const JoinBody = z.object({ token: z.string().min(8).max(200), locale: z.enum(LOCALES) });
const RestoreBody = z.object({ phrase: z.string().min(3).max(300) });

export const phraseAccess = (opts: PhraseAccessOptions) => {
  const limiter = createFailureLimiter(5, 15 * 60 * 1000);

  return {
    id: 'phrase-access',
    endpoints: {
      phraseJoin: createAuthEndpoint('/phrase/join', { method: 'POST' }, async (ctx) => {
        const body = JoinBody.safeParse(ctx.body);
        if (!body.success) throw APIError.from('BAD_REQUEST', { code: 'bad-request', message: 'Send { token, locale } with locale "pl" or "en".' });

        const linkApp = peekShareLinkApp(opts.db, body.data.token);
        if (linkApp) {
          const existing = await getSessionFromCtx(ctx);
          const alreadyMember = existing && opts.db.prepare('SELECT 1 FROM member m JOIN organization o ON o.id = m.organizationId WHERE o.slug = ? AND m.userId = ?')
            .pluck().get(linkApp, existing.user.id) !== undefined;
          const anonymous = existing && opts.db.prepare('SELECT 1 FROM phrase_credential WHERE user_id = ?').pluck().get(existing.user.id) !== undefined;
          if (alreadyMember && anonymous) {
            throw APIError.from('CONFLICT', { code: 'already-joined', message: 'You are already in this app. Open it directly instead of using the invitation link again.' });
          }
        }

        const link = consumeShareLink(opts.db, body.data.token, new Date());
        if (!link.ok) throw APIError.from('BAD_REQUEST', { code: `link-${link.reason}`, message: 'This link cannot be used. Ask the person who sent it for a new one.' });

        const orgId = opts.db.prepare('SELECT id FROM organization WHERE slug = ?').pluck().get(link.app);
        if (typeof orgId !== 'string') throw APIError.from('SERVICE_UNAVAILABLE', { code: 'app-not-ready', message: 'App is not set up yet. Try again later.' });

        const user = await ctx.context.internalAdapter.createUser(
          { email: `anon-${randomUUID()}@anon.invalid`, name: 'anonymous', emailVerified: false },
          { method: 'anonymous' },
        );
        // The adapter writes asynchronously, so no SQLite transaction spans these steps; remove the half-made user instead.
        try {
          let phrase = '';
          for (let attempt = 0; attempt < 3 && phrase === ''; attempt++) {
            const candidate = generatePhrase(opts.wordlists[body.data.locale]);
            const res = opts.db.prepare('INSERT OR IGNORE INTO phrase_credential (user_id, lookup, locale, created_at) VALUES (?, ?, ?, ?)')
              .run(user.id, phraseLookup(opts.pepper, normalizePhrase(candidate)), body.data.locale, new Date().toISOString());
            if (res.changes === 1) phrase = candidate;
          }
          if (phrase === '') throw new Error('Could not generate a unique phrase in 3 attempts; check the word list size.');

          await opts.addMember(user.id, orgId);
          const session = await ctx.context.internalAdapter.createSession(user.id);
          await setSessionCookie(ctx, { session, user });
          return ctx.json({ phrase, app: link.app });
        } catch (err) {
          opts.db.prepare('DELETE FROM member WHERE userId = ?').run(user.id);
          opts.db.prepare('DELETE FROM phrase_credential WHERE user_id = ?').run(user.id);
          await ctx.context.internalAdapter.deleteUser(user.id);
          throw err;
        }
      }),

      phraseRestore: createAuthEndpoint('/phrase/restore', { method: 'POST' }, async (ctx) => {
        const ip = ctx.request?.headers.get(CLIENT_IP_HEADER) ?? 'unknown';
        const now = Date.now();
        if (limiter.isBlocked(ip, now)) throw APIError.from('TOO_MANY_REQUESTS', { code: 'too-many-attempts', message: 'Too many attempts. Wait 15 minutes and try again.' });

        const body = RestoreBody.safeParse(ctx.body);
        if (!body.success) throw APIError.from('BAD_REQUEST', { code: 'bad-request', message: 'Send { phrase } with the five words you were given.' });

        const lookup = phraseLookup(opts.pepper, normalizePhrase(body.data.phrase));
        const userId = opts.db.prepare('SELECT user_id FROM phrase_credential WHERE lookup = ?').pluck().get(lookup);
        const user = typeof userId === 'string' ? await ctx.context.internalAdapter.findUserById(userId) : null;
        if (!user) {
          limiter.fail(ip, now);
          throw APIError.from('UNAUTHORIZED', { code: 'phrase-unknown', message: 'No journal matches this phrase. Check the words and their order.' });
        }
        // No limiter.reset here: anyone holding one valid phrase could otherwise interleave it to keep guessing others.
        const session = await ctx.context.internalAdapter.createSession(user.id);
        await setSessionCookie(ctx, { session, user });
        return ctx.json({ ok: true });
      }),
    },
  } satisfies BetterAuthPlugin;
};

export function verifyPhraseForUser(db: Db, pepper: string, userId: string, phrase: string): boolean {
  const lookup = phraseLookup(pepper, normalizePhrase(phrase));
  return db.prepare('SELECT 1 FROM phrase_credential WHERE user_id = ? AND lookup = ?').pluck().get(userId, lookup) !== undefined;
}
