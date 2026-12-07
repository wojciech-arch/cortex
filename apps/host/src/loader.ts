import { join } from 'node:path';
import { createLogger, parseAppMeta, type AppMeta } from '@cortex/platform-core';
import { openDb, runMigrations, type Db } from '@cortex/platform-db';
import { ensureDefaultPrompts, type CallModel } from '@cortex/platform-ai';
import type { AppServerResult, RegistryEntry } from '@cortex/platform-server';
import { buildContext } from './context';

export type LoadedApp =
  | { slug: string; status: 'ok'; meta: AppMeta; result: AppServerResult; db: Db }
  | { slug: string; status: 'unavailable'; error: string };

const log = createLogger('host:loader');

export async function loadApps(registry: readonly RegistryEntry[], platformDb: Db, dataDir: string, callModel: CallModel, links: { shareLinkKey: Buffer; baseURL: string }): Promise<LoadedApp[]> {
  const loaded: LoadedApp[] = [];
  for (const entry of registry) {
    let db: Db | undefined;
    try {
      const mod = await entry.load();
      const meta = parseAppMeta(mod.meta);
      if (meta.slug !== entry.slug) throw new Error(`meta.slug "${meta.slug}" does not match the registry slug "${entry.slug}". Rename one of them.`);
      db = openDb(join(dataDir, 'apps', `${meta.slug}.db`));
      const result = mod.server(buildContext(meta, db, platformDb, callModel, links));
      runMigrations(db, result.migrations);
      if (result.prompts) ensureDefaultPrompts(platformDb, meta.slug, result.prompts);
      loaded.push({ slug: entry.slug, status: 'ok', meta, result, db });
      log.info('app loaded', { slug: meta.slug });
    } catch (err) {
      db?.close();
      const error = err instanceof Error ? err.message : String(err);
      loaded.push({ slug: entry.slug, status: 'unavailable', error });
      log.error('app failed to load; skipped', { slug: entry.slug, error });
    }
  }
  return loaded;
}
