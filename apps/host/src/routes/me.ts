import { Router, json, type Response } from 'express';
import { z } from 'zod';
import { createLogger } from '@cortex/platform-core';
import type { Db } from '@cortex/platform-db';
import { deleteUserEverywhere, isAnonymousUser, verifyPhraseForUser, type CortexAuth } from '@cortex/platform-auth';
import type { LoadedApp } from '../loader';
import { sessionUser } from '../session';

const DeleteBody = z.object({ phrase: z.string().min(3).max(300) });
const log = createLogger('host:delete');

export type UserDeletionFailure = 'apps-unavailable' | 'cleanup-failed';

export class UserDeletionError extends Error {
  constructor(readonly reason: UserDeletionFailure, readonly slugs: readonly string[], message: string) {
    super(message);
    this.name = 'UserDeletionError';
  }
}

/** Answers a UserDeletionError (503 while an app is unavailable, 500 when a cleanup failed); returns false for any other error. */
export function sendUserDeletionError(res: Response, err: unknown): boolean {
  if (!(err instanceof UserDeletionError)) return false;
  res.status(err.reason === 'apps-unavailable' ? 503 : 500).json({ code: err.reason, message: err.message });
  return true;
}

export function meRoutes(loaded: readonly LoadedApp[], platformDb: Db, auth: CortexAuth, pepper: string): Router {
  const r = Router();
  r.post('/me/delete', json(), async (req, res) => {
    const u = sessionUser(res.locals);
    if (!u) {
      res.status(401).json({ code: 'signed-out', message: 'Sign in first (open your invite link or enter your phrase).' });
      return;
    }
    if (!isAnonymousUser(platformDb, u.id)) {
      res.status(403).json({ code: 'forbidden', message: 'Only phrase-based accounts can delete themselves here. Admin accounts are removed by the superadmin.' });
      return;
    }
    const body = DeleteBody.safeParse(req.body);
    if (!body.success || !verifyPhraseForUser(platformDb, pepper, u.id, body.data.phrase)) {
      res.status(403).json({ code: 'phrase-mismatch', message: 'The phrase does not match this journal. Nothing was deleted.' });
      return;
    }
    try {
      await deleteEverywhere(loaded, platformDb, auth, u.id);
    } catch (err) {
      if (!sendUserDeletionError(res, err)) throw err;
      return;
    }
    res.status(204).end();
  });
  return r;
}

/**
 * Removes the user's data from every app, then the platform user. The platform user is kept (so the caller can retry)
 * when an app is unavailable or any app cleanup throws; apps must therefore make onUserDeleted idempotent.
 */
export async function deleteEverywhere(loaded: readonly LoadedApp[], platformDb: Db, auth: CortexAuth, userId: string): Promise<void> {
  const unavailable = loaded.flatMap((a) => (a.status === 'ok' ? [] : [a.slug]));
  if (unavailable.length > 0) {
    throw new UserDeletionError('apps-unavailable', unavailable,
      `Deletion is paused because ${unavailable.join(', ')} ${unavailable.length === 1 ? 'is' : 'are'} unavailable and still may hold your data. Nothing was deleted; try again later.`);
  }
  const failed: string[] = [];
  for (const a of loaded) {
    if (a.status !== 'ok' || !a.result.onUserDeleted) continue;
    try {
      a.result.onUserDeleted(userId);
    } catch (err) {
      failed.push(a.slug);
      log.error('app user cleanup failed; platform user kept', { slug: a.slug, userId, error: err instanceof Error ? err.message : String(err) });
    }
  }
  if (failed.length > 0) {
    throw new UserDeletionError('cleanup-failed', failed,
      'Deletion did not finish; your account was not removed and your phrase still works. Try again later.');
  }
  await deleteUserEverywhere(auth, platformDb, userId);
}
