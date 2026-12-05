import express, { type ErrorRequestHandler, type Express } from 'express';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { toNodeHandler } from 'better-auth/node';
import { createLogger } from '@cortex/platform-core';
import type { Db } from '@cortex/platform-db';
import type { CallModel } from '@cortex/platform-ai';
import { CLIENT_IP_HEADER, ensureAppOrganizations, type CortexAuth } from '@cortex/platform-auth';
import type { RegistryEntry } from '@cortex/platform-server';
import { loadApps, type LoadedApp } from './loader';
import { catalogueRoutes } from './routes/catalogue';
import { meRoutes } from './routes/me';
import { adminRoutes } from './routes/admin';
import { sessionMiddleware } from './session';

export interface HostDeps {
  platformDb: Db;
  dataDir: string;
  registry: readonly RegistryEntry[];
  auth: CortexAuth;
  callModel: CallModel;
  pepper: string;
  /** Public origin (CORTEX_BASE_URL); share-link URLs are built from it, never from the request Host header. */
  baseURL: string;
  webDist?: string;
}

const log = createLogger('host');

export async function createHost(deps: HostDeps): Promise<{ app: Express; loaded: LoadedApp[] }> {
  const loaded = await loadApps(deps.registry, deps.platformDb, deps.dataDir, deps.callModel);
  await ensureAppOrganizations(deps.auth, deps.platformDb, loaded.flatMap((a) => (a.status === 'ok' ? [{ slug: a.slug, name: a.meta.name.en }] : [])));

  const app = express();
  // nginx on the same machine is the only trusted proxy; X-Forwarded-For from anywhere else is ignored.
  app.set('trust proxy', 'loopback');
  // The single client-IP source for both auth rate limiters (createAuth reads only this header); any client value is replaced.
  // Bodies under /api/auth are never logged: the join request carries the share token and its response the phrase.
  app.use('/api/auth', (req, _res, next) => { req.headers[CLIENT_IP_HEADER] = req.ip ?? ''; next(); });
  app.all('/api/auth/*', toNodeHandler(deps.auth));
  app.use(sessionMiddleware(deps.auth));
  app.use('/api', catalogueRoutes(loaded, deps.platformDb));
  app.use('/api', meRoutes(loaded, deps.platformDb, deps.auth, deps.pepper));
  app.use('/api/admin', adminRoutes(loaded, deps));

  for (const a of loaded) {
    if (a.status === 'ok') {
      const appErrors: ErrorRequestHandler = (err, _req, res, _next) => {
        const msg = err instanceof Error ? err.message : String(err);
        log.error('app request failed', { slug: a.slug, error: msg });
        res.status(500).json({ code: 'app-error', message: `${a.slug} failed to handle this request. Try again; if it repeats, check the server logs.` });
      };
      app.use(`/api/a/${a.slug}`, express.json({ limit: '200kb' }), a.result.router, appErrors);
    } else {
      app.use(`/api/a/${a.slug}`, (_req, res) => {
        res.status(503).json({ code: 'app-unavailable', message: `${a.slug} is unavailable right now. An admin can see why in the server log.` });
      });
    }
  }
  app.use('/api', (_req, res) => { res.status(404).json({ code: 'not-found', message: 'Unknown API route.' }); });

  if (deps.webDist && existsSync(deps.webDist)) {
    const dist = resolve(deps.webDist);
    app.use(express.static(dist, { index: false }));
    app.get('*', (_req, res) => res.sendFile(resolve(dist, 'index.html')));
  }

  const hostErrors: ErrorRequestHandler = (err, _req, res, _next) => {
    log.error('request failed', { error: err instanceof Error ? err.message : String(err) });
    res.status(500).json({ code: 'server-error', message: 'Something failed on the server. Try again; if it repeats, check the server logs.' });
  };
  app.use(hostErrors);
  return { app, loaded };
}
