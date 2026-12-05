import { join } from 'node:path';
import { openDb, runMigrations } from '@cortex/platform-db';
import { aiMigrations } from '@cortex/platform-ai';
import { WORDLISTS, createAuth, createSuperadmin, migratePlatformAuth } from '@cortex/platform-auth';
import { loadConfig } from '../src/config';

const [email, name] = [process.argv[2], process.argv[3]];
if (!email || !name) {
  console.error('Usage: pnpm create:superadmin <email> <name>   (password is read from stdin)');
  process.exit(1);
}
const chunks: Buffer[] = [];
for await (const c of process.stdin) chunks.push(c as Buffer);
const password = Buffer.concat(chunks).toString('utf8').trim();

const config = loadConfig();
const db = openDb(join(config.DATA_DIR, 'platform.db'));
const auth = createAuth({ db, secret: config.BETTER_AUTH_SECRET, baseURL: config.CORTEX_BASE_URL, pepper: config.PHRASE_PEPPER, wordlists: WORDLISTS });
await migratePlatformAuth(auth, db);
runMigrations(db, aiMigrations);
const { userId } = await createSuperadmin(auth, db, { email, name, password });
console.log(`Superadmin created (${userId}). Restart the host so it creates app organizations.`);
