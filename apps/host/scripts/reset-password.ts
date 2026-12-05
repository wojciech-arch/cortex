import { join } from 'node:path';
import { openDb } from '@cortex/platform-db';
import { WORDLISTS, createAuth, migratePlatformAuth, setUserPassword } from '@cortex/platform-auth';
import { loadConfig } from '../src/config';

const email = process.argv[2];
if (!email) {
  console.error('Usage: pnpm reset:password <email>   (two matching password lines are read from stdin)');
  process.exit(1);
}
const chunks: Buffer[] = [];
for await (const c of process.stdin) chunks.push(c as Buffer);
const [password = '', confirmation] = Buffer.concat(chunks).toString('utf8').split('\n');
if (password !== confirmation) {
  console.error('The two password lines differ or the second is missing. Pipe both: read -rs P1; read -rs P2; printf \'%s\\n%s\\n\' "$P1" "$P2" | pnpm reset:password <email>');
  process.exit(1);
}

const config = loadConfig();
const db = openDb(join(config.DATA_DIR, 'platform.db'));
const auth = createAuth({ db, secret: config.BETTER_AUTH_SECRET, baseURL: config.CORTEX_BASE_URL, pepper: config.PHRASE_PEPPER, wordlists: WORDLISTS });
await migratePlatformAuth(auth, db);
const userId = db.prepare('SELECT id FROM user WHERE lower(email) = lower(?)').pluck().get(email);
if (typeof userId !== 'string') {
  console.error(`No user with email ${email}. Check the address; list users in the admin page.`);
  process.exit(1);
}
await setUserPassword(auth, userId, password);
const signedIn = await auth.api.signInEmail({ body: { email, password }, asResponse: true });
if (signedIn.status !== 200) {
  console.error(`The password was saved but a test sign-in returned ${signedIn.status}. Check the server log and try again.`);
  process.exit(1);
}
console.log(`Password reset for ${email}. All their sessions were ended.`);
