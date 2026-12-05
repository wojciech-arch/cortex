import { join } from 'node:path';
import { openDb, runMigrations } from '@cortex/platform-db';
import { aiMigrations } from '@cortex/platform-ai';
import { WORDLISTS, createAuth, createSuperadmin, migratePlatformAuth } from '@cortex/platform-auth';
import { loadConfig } from '../src/config';

const [email, name] = [process.argv[2], process.argv[3]];
if (!email || !name) {
  console.error('Usage: pnpm create:superadmin <email> <name>   (two matching password lines are read from stdin)');
  process.exit(1);
}
const chunks: Buffer[] = [];
for await (const c of process.stdin) chunks.push(c as Buffer);
const [password = '', confirmation] = Buffer.concat(chunks).toString('utf8').split('\n');
if (password !== confirmation) {
  console.error('The two password lines differ or the second is missing. Pipe both: read -rs P1; read -rs P2; printf \'%s\\n%s\\n\' "$P1" "$P2" | pnpm create:superadmin <email> <name>');
  process.exit(1);
}
if (password !== password.trim()) {
  console.error('The password starts or ends with whitespace, which is easy to mistype later. Choose one without leading or trailing spaces.');
  process.exit(1);
}

const config = loadConfig();
const db = openDb(join(config.DATA_DIR, 'platform.db'));
const auth = createAuth({ db, secret: config.BETTER_AUTH_SECRET, baseURL: config.CORTEX_BASE_URL, pepper: config.PHRASE_PEPPER, wordlists: WORDLISTS });
await migratePlatformAuth(auth, db);
runMigrations(db, aiMigrations);
const { userId } = await createSuperadmin(auth, db, { email, name, password });
console.log(`Superadmin created (${userId}). Restart the host so it creates app organizations.`);
