import { join } from 'node:path';
import { createLogger } from '@cortex/platform-core';
import { openDb, runMigrations } from '@cortex/platform-db';
import { aiMigrations } from '@cortex/platform-ai';
import { WORDLISTS, createAuth, deriveShareLinkKey, migratePlatformAuth } from '@cortex/platform-auth';
import { loadConfig } from './config';
import { createHost } from './create-host';
import { listen } from './listen';
import { pickCallModel } from './pick-call-model';
import { registry } from './registry.generated';

const log = createLogger('host');
const config = loadConfig();
const picked = (() => {
  try {
    return pickCallModel(process.env);
  } catch (e) {
    console.error(e instanceof Error ? e.message : String(e));
    return process.exit(1);
  }
})();
if (picked.fake) log.warn('fake AI model enabled');
const platformDb = openDb(join(config.DATA_DIR, 'platform.db'));
const auth = createAuth({
  db: platformDb, secret: config.BETTER_AUTH_SECRET, baseURL: config.CORTEX_BASE_URL, pepper: config.PHRASE_PEPPER, wordlists: WORDLISTS,
  trustedOrigins: process.env['NODE_ENV'] === 'production' ? [] : ['http://localhost:5173'],
});
await migratePlatformAuth(auth, platformDb);
runMigrations(platformDb, aiMigrations);

const { app, loaded } = await createHost({ platformDb, dataDir: config.DATA_DIR, registry, auth, callModel: picked.callModel, pepper: config.PHRASE_PEPPER, shareLinkKey: deriveShareLinkKey(config.BETTER_AUTH_SECRET), baseURL: config.CORTEX_BASE_URL, webDist: config.WEB_DIST });
listen(app, { port: config.PORT, host: config.HOST, apps: loaded.map((a) => `${a.slug}:${a.status}`) }, log);
