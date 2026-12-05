import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

// src/config.ts and the bundled dist/main.js both sit two levels below apps/host, so this is the
// repo root in dev, tests and production; relative paths never depend on the process cwd.
const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const fromRoot = (p: string) => resolve(REPO_ROOT, p);

const secret = (name: string) =>
  z.string({ required_error: `${name} is not set; generate one with: openssl rand -base64 48` })
    .min(32, `${name} must be 32+ chars: openssl rand -base64 48`);

const ConfigSchema = z.object({
  PORT: z.coerce.number().int().positive().default(3102),
  // Loopback only: Apache on the same machine is the public entry point.
  HOST: z.string().min(1, 'HOST: set an interface address such as 127.0.0.1').default('127.0.0.1'),
  CORTEX_BASE_URL: z.string().url(),
  DATA_DIR: z.string().default('./data').transform(fromRoot),
  BETTER_AUTH_SECRET: secret('BETTER_AUTH_SECRET'),
  PHRASE_PEPPER: secret('PHRASE_PEPPER'),
  WEB_DIST: z.string().default('apps/web/dist').transform(fromRoot),
});
export type Config = z.infer<typeof ConfigSchema>;

export function loadConfig(env: Record<string, string | undefined> = process.env): Config {
  const r = ConfigSchema.safeParse(env);
  if (!r.success) {
    throw new Error(`Invalid configuration: ${r.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')}. Copy .env.example to .env and fill it in.`);
  }
  return r.data;
}
