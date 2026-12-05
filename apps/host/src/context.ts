import type { RequestHandler, Response } from 'express';
import type { AppMeta } from '@cortex/platform-core';
import { createLogger } from '@cortex/platform-core';
import type { Db } from '@cortex/platform-db';
import { createAppAi, type CallModel } from '@cortex/platform-ai';
import { getAppRole, isAnonymousUser, roleSatisfies } from '@cortex/platform-auth';
import type { AppServerContext, CortexUser } from '@cortex/platform-server';
import { sessionUser } from './session';
import { lookupUsers } from './users';

export function buildContext(meta: AppMeta, appDb: Db, platformDb: Db, callModel: CallModel): AppServerContext {
  const log = createLogger(`app:${meta.slug}`);
  const requireRole = (role: string): RequestHandler => {
    if (!meta.roles.includes(role)) {
      throw new Error(`requireRole("${role}") in ${meta.slug}: "${role}" is not in meta.roles (${meta.roles.join(', ')}). Declare it in meta.ts or use a declared role.`);
    }
    return (_req, res, next) => {
      const u = sessionUser(res.locals);
      if (!u) {
        res.status(401).json({ code: 'signed-out', message: 'Sign in first (or open your invite link / enter your phrase).' });
        return;
      }
      const appRole = getAppRole(platformDb, meta.slug, u.id);
      const isSuperadmin = u.role === 'admin';
      if (!isSuperadmin && !roleSatisfies(appRole, role)) {
        res.status(403).json({ code: 'forbidden', message: `This needs the "${role}" role in ${meta.slug}. Ask an app admin.` });
        return;
      }
      res.locals['cortexUser'] = { id: u.id, name: u.name, isSuperadmin, isAnonymous: isAnonymousUser(platformDb, u.id), appRole } satisfies CortexUser;
      next();
    };
  };
  const currentUser = (res: Response): CortexUser => {
    const v = res.locals['cortexUser'];
    if (!v) throw new Error(`currentUser() called without requireRole() on this route in ${meta.slug}. Add ctx.requireRole(...) before the handler.`);
    return v as CortexUser;
  };
  return {
    meta,
    db: appDb,
    ai: createAppAi({ platformDb, meta, callModel, log }),
    requireRole,
    currentUser,
    users: { lookup: (ids) => lookupUsers(platformDb, ids) },
    log,
  };
}
