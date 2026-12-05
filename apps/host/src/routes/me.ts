import { Router, json } from 'express';
import { z } from 'zod';
import type { Db } from '@cortex/platform-db';
import { deleteUserEverywhere, isAnonymousUser, verifyPhraseForUser, type CortexAuth } from '@cortex/platform-auth';
import type { LoadedApp } from '../loader';
import { sessionUser } from '../session';

const DeleteBody = z.object({ phrase: z.string().min(3).max(300) });

export function meRoutes(loaded: readonly LoadedApp[], platformDb: Db, auth: CortexAuth, pepper: string): Router {
  const r = Router();
  r.post('/me/delete', json(), async (req, res, next) => {
    try {
      const u = sessionUser(res.locals);
      if (!u || !isAnonymousUser(platformDb, u.id)) {
        res.status(403).json({ code: 'forbidden', message: 'Only phrase-based accounts can delete themselves here. Admin accounts are removed by the superadmin.' });
        return;
      }
      const body = DeleteBody.safeParse(req.body);
      if (!body.success || !verifyPhraseForUser(platformDb, pepper, u.id, body.data.phrase)) {
        res.status(403).json({ code: 'phrase-mismatch', message: 'The phrase does not match this journal. Nothing was deleted.' });
        return;
      }
      await deleteEverywhere(loaded, platformDb, auth, u.id);
      res.status(204).end();
    } catch (err) {
      next(err);
    }
  });
  return r;
}

export async function deleteEverywhere(loaded: readonly LoadedApp[], platformDb: Db, auth: CortexAuth, userId: string): Promise<void> {
  for (const a of loaded) if (a.status === 'ok') a.result.onUserDeleted?.(userId);
  await deleteUserEverywhere(auth, platformDb, userId);
}
