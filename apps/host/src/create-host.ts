import express, { type ErrorRequestHandler, type Express, type RequestHandler } from 'express';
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
  /** Derived from BETTER_AUTH_SECRET by deriveShareLinkKey; encrypts share-link tokens so admins can copy a link again. */
  shareLinkKey: Buffer;
  /** Public origin (CORTEX_BASE_URL); share-link URLs are built from it, never from the request Host header. */
  baseURL: string;
  webDist?: string;
}

const log = createLogger('host');
const APP_JSON_LIMIT = '200kb';

interface ClientError { status: number; body: { code: string; message: string } }

// Body-parser and similar middleware signal client mistakes with a 4xx status; those are not app failures.
function clientError(err: unknown): ClientError | null {
  if (typeof err !== 'object' || err === null) return null;
  const { status, statusCode, type } = err as { status?: unknown; statusCode?: unknown; type?: unknown };
  const code = typeof status === 'number' ? status : typeof statusCode === 'number' ? statusCode : null;
  if (code === null || code < 400 || code > 499) return null;
  if (code === 413) return { status: 413, body: { code: 'payload-too-large', message: 'Request body is too large. Send less data.' } };
  if (type === 'entity.parse.failed') return { status: 400, body: { code: 'bad-json', message: 'Request body is not valid JSON. Fix the payload and retry.' } };
  return { status: code, body: { code: 'bad-request', message: `The request was rejected (${code}). Check it and retry.` } };
}

const securityHeaders: RequestHandler = (_req, res, next) => {
  res.set({
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'X-Frame-Options': 'DENY',
    'Content-Security-Policy': "frame-ancestors 'none'",
  });
  next();
};

const errorType = (err: unknown) => (typeof err === 'object' && err !== null && 'type' in err && typeof err.type === 'string' ? err.type : undefined);

async function ensureOrganizations(loaded: readonly LoadedApp[], deps: HostDeps): Promise<LoadedApp[]> {
  const out: LoadedApp[] = [];
  for (const a of loaded) {
    if (a.status !== 'ok') {
      out.push(a);
      continue;
    }
    try {
      await ensureAppOrganizations(deps.auth, deps.platformDb, [{ slug: a.slug, name: a.meta.name.en }]);
      out.push(a);
    } catch (err) {
      const error = err instanceof Error ? err.message : String(err);
      a.db.close();
      out.push({ slug: a.slug, status: 'unavailable', error });
      log.error('app organization setup failed; app unavailable', { slug: a.slug, error });
    }
  }
  return out;
}

export async function createHost(deps: HostDeps): Promise<{ app: Express; loaded: LoadedApp[] }> {
  const loaded = await ensureOrganizations(await loadApps(deps.registry, deps.platformDb, deps.dataDir, deps.callModel, { shareLinkKey: deps.shareLinkKey, baseURL: deps.baseURL }), deps);

  const app = express();
  app.disable('x-powered-by');
  app.use(securityHeaders);
  // Apache on the same machine is the only trusted proxy; X-Forwarded-For from anywhere else is ignored.
  app.set('trust proxy', 'loopback');
  // The single client-IP source for both auth rate limiters (createAuth reads only this header) and for apps; any client value is replaced.
  app.use((req, _res, next) => {
    req.headers[CLIENT_IP_HEADER] = req.ip ?? '';
    next();
  });
  // Bodies under /api/auth are never logged: the join request carries the share token and its response the phrase.
  app.all('/api/auth/*splat', toNodeHandler(deps.auth));
  app.use('/api', sessionMiddleware(deps.auth));
  app.use('/api', catalogueRoutes(loaded, deps.platformDb));
  app.use('/api', meRoutes(loaded, deps.platformDb, deps.auth, deps.pepper));
  app.use('/api/admin', adminRoutes(loaded, deps));

  for (const a of loaded) {
    if (a.status === 'ok') {
      const appErrors: ErrorRequestHandler = (err, _req, res, next) => {
        const rejected = clientError(err);
        if (rejected) log.warn('app request rejected', { slug: a.slug, status: rejected.status, type: errorType(err) });
        else log.error('app request failed', { slug: a.slug, error: err instanceof Error ? err.message : String(err) });
        if (res.headersSent) {
          next(err);
          return;
        }
        if (rejected) {
          res.status(rejected.status).json(rejected.body);
          return;
        }
        res.status(500).json({ code: 'app-error', message: `${a.slug} failed to handle this request. Try again; if it repeats, check the server logs.` });
      };
      app.use(`/api/a/${a.slug}`, express.json({ limit: APP_JSON_LIMIT }), a.result.router, appErrors);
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
    app.get('/{*splat}', (_req, res) => res.sendFile(resolve(dist, 'index.html')));
  }

  const hostErrors: ErrorRequestHandler = (err, req, res, next) => {
    const rejected = clientError(err);
    // App errors were logged with their slug by the app's handler before being handed on here.
    if (!req.originalUrl.startsWith('/api/a/')) {
      if (rejected) log.warn('request rejected', { status: rejected.status, type: errorType(err) });
      else log.error('request failed', { error: err instanceof Error ? err.message : String(err) });
    }
    if (res.headersSent) {
      next(err);
      return;
    }
    if (rejected) {
      res.status(rejected.status).json(rejected.body);
      return;
    }
    res.status(500).json({ code: 'server-error', message: 'Something failed on the server. Try again; if it repeats, check the server logs.' });
  };
  app.use(hostErrors);
  return { app, loaded };
}
