import { Router } from 'express';
import type { Db } from '@cortex/platform-db';
import { getAppRole, isAnonymousUser } from '@cortex/platform-auth';
import type { LoadedApp } from '../loader';
import { sessionUser } from '../session';

export function catalogueRoutes(loaded: readonly LoadedApp[], platformDb: Db): Router {
  const r = Router();
  r.get('/health', (_req, res) => {
    res.json({ ok: true, apps: Object.fromEntries(loaded.map((a) => [a.slug, a.status])) });
  });
  r.get('/me', (_req, res) => {
    const u = sessionUser(res.locals);
    res.json({ user: u ? { id: u.id, name: u.name, isSuperadmin: u.role === 'admin', isAnonymous: isAnonymousUser(platformDb, u.id) } : null });
  });
  r.get('/catalogue', (_req, res) => {
    const u = sessionUser(res.locals);
    if (!u) {
      res.status(401).json({ code: 'signed-out', message: 'Sign in first.' });
      return;
    }
    const apps = loaded.flatMap((a) => {
      if (a.status !== 'ok') return [];
      const role = u.role === 'admin' ? 'owner' : getAppRole(platformDb, a.slug, u.id);
      if (!role) return [];
      return [{ slug: a.slug, name: a.meta.name, description: a.meta.description, icon: a.meta.icon, access: a.meta.access, role }];
    });
    res.json({ apps });
  });
  return r;
}
