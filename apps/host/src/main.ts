import { join } from 'node:path';
import { createLogger } from '@cortex/platform-core';
import { openDb, runMigrations } from '@cortex/platform-db';
import { aiMigrations, callModelWithAiSdk } from '@cortex/platform-ai';
import { WORDLISTS, createAuth, migratePlatformAuth } from '@cortex/platform-auth';
import { loadConfig } from './config';
import { createHost } from './create-host';
import { listen } from './listen';
import { registry } from './registry.generated';

const log = createLogger('host');
const config = loadConfig();
const platformDb = openDb(join(config.DATA_DIR, 'platform.db'));
const auth = createAuth({
  db: platformDb, secret: config.BETTER_AUTH_SECRET, baseURL: config.CORTEX_BASE_URL, pepper: config.PHRASE_PEPPER, wordlists: WORDLISTS,
  trustedOrigins: process.env['NODE_ENV'] === 'production' ? [] : ['http://localhost:5173'],
});
await migratePlatformAuth(auth, platformDb);
runMigrations(platformDb, aiMigrations);

const { app, loaded } = await createHost({ platformDb, dataDir: config.DATA_DIR, registry, auth, callModel: callModelWithAiSdk, pepper: config.PHRASE_PEPPER, baseURL: config.CORTEX_BASE_URL, webDist: config.WEB_DIST });
listen(app, { port: config.PORT, host: config.HOST, apps: loaded.map((a) => `${a.slug}:${a.status}`) }, log);
