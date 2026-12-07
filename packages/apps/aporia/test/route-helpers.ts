import express, { type RequestHandler } from 'express';
import type { AppAi } from '@cortex/platform-ai';
import type { AppServerContext, CortexUser } from '@cortex/platform-server';
import { META } from '../src/meta';
import { adminRouter } from '../src/server/admin-routes';
import { userRouter } from '../src/server/routes';
import { freshDb } from './helpers';

export interface LogEntry { level: 'info' | 'warn' | 'error'; msg: string; fields?: Record<string, unknown> }

export function testApp(ai: AppAi, now = () => new Date('2026-12-05T10:00:00Z')) {
  const db = freshDb();
  const logs: LogEntry[] = [];
  const requireRole = (required: string): RequestHandler => (req, res, next) => {
    const id = req.header('x-test-user');
    if (!id) { res.status(401).json({ code: 'signed-out', message: 'Sign in first.' }); return; }
    const appRole = req.header('x-test-role') ?? 'member';
    if (required === 'admin' && appRole !== 'admin') { res.status(403).json({ code: 'forbidden', message: 'This area is for admins only.' }); return; }
    res.locals['cortexUser'] = { id, name: req.header('x-test-name') ?? id, isSuperadmin: false, isAnonymous: true, appRole } satisfies CortexUser;
    next();
  };
  const ctx: AppServerContext = {
    meta: META, db, ai, requireRole,
    currentUser: (res) => res.locals['cortexUser'] as CortexUser,
    users: { lookup: () => [] },
    invites: { create: () => { throw new Error('aporia does not create invites'); }, url: () => null, idForToken: () => null, revoke: () => {} },
    log: {
      info: (msg, fields) => { logs.push({ level: 'info', msg, fields }); },
      warn: (msg, fields) => { logs.push({ level: 'warn', msg, fields }); },
      error: (msg, fields) => { logs.push({ level: 'error', msg, fields }); },
    },
  };
  const app = express();
  app.use(express.json());
  app.use(userRouter(ctx, now));
  return { app, db, ctx, logs };
}

export function adminApp() {
  const { ctx, logs } = testApp({ run: async () => ({ kind: 'ok' as const, text: '' }) });
  const app = express();
  app.use(express.json());
  app.use('/admin', adminRouter(ctx));
  return { app, db: ctx.db, logs };
}
