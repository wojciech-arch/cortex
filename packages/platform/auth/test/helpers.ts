import { openDb } from '@cortex/platform-db';
import { createAuth, migratePlatformAuth } from '../src';

export const TEST_WORDS = {
  pl: Array.from({ length: 2048 }, (_, i) => `slowo${i}`),
  en: Array.from({ length: 2048 }, (_, i) => `word${i}`),
};

export async function makeAuth(extra: { trustedOrigins?: string[] } = {}) {
  const db = openDb(':memory:');
  const auth = createAuth({ db, secret: 'x'.repeat(40), baseURL: 'http://localhost:3101', pepper: 'p'.repeat(40), wordlists: TEST_WORDS, ...extra });
  await migratePlatformAuth(auth, db);
  return { db, auth };
}
