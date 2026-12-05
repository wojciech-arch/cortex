import { openDb } from '@cortex/platform-db';
import { createAuth, migratePlatformAuth } from '../src';

export const TEST_WORDS = {
  pl: Array.from({ length: 2048 }, (_, i) => `slowo${i}`),
  en: Array.from({ length: 2048 }, (_, i) => `word${i}`),
};

export async function makeAuth(extra: { trustedOrigins?: string[]; wordlists?: typeof TEST_WORDS } = {}) {
  const db = openDb(':memory:');
  const auth = createAuth({ db, secret: 'x'.repeat(40), baseURL: 'http://localhost:3101', pepper: 'p'.repeat(40), wordlists: TEST_WORDS, ...extra });
  await migratePlatformAuth(auth, db);
  return { db, auth };
}

export const BASE_ORIGIN = 'http://localhost:3101';

type TestAuth = Awaited<ReturnType<typeof makeAuth>>['auth'];

export async function sessionCookie(auth: TestAuth, email: string, password: string): Promise<string> {
  const res = await auth.api.signInEmail({ body: { email, password }, asResponse: true });
  const setCookie = res.headers.getSetCookie();
  if (res.status !== 200 || setCookie.length === 0) throw new Error(`sign-in for test user failed with ${res.status}`);
  return setCookie.map((c) => c.split(';')[0]).join('; ');
}

export function httpRequest(auth: TestAuth, path: string, init: { method?: string; cookie?: string; body?: unknown } = {}): Promise<Response> {
  const headers: Record<string, string> = { origin: BASE_ORIGIN };
  if (init.cookie) headers['cookie'] = init.cookie;
  if (init.body !== undefined) headers['content-type'] = 'application/json';
  return auth.handler(new Request(`${BASE_ORIGIN}/api/auth${path}`, {
    method: init.method ?? 'GET',
    headers,
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  }));
}
