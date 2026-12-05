import { describe, expect, it } from 'vitest';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig } from '../src/config';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const valid = { CORTEX_BASE_URL: 'http://localhost:3102', BETTER_AUTH_SECRET: 'a'.repeat(32), PHRASE_PEPPER: 'b'.repeat(32) };

describe('loadConfig', () => {
  it('accepts a complete environment and resolves paths from the repo root', () => {
    const config = loadConfig(valid);
    expect(config.PORT).toBe(3102);
    expect(config.HOST).toBe('127.0.0.1');
    expect(config.DATA_DIR).toBe(resolve(repoRoot, 'data'));
    expect(config.WEB_DIST).toBe(resolve(repoRoot, 'apps/web/dist'));
  });
  it('resolves relative DATA_DIR and WEB_DIST from the repo root and keeps absolute ones', () => {
    const config = loadConfig({ ...valid, DATA_DIR: 'var/cortex', WEB_DIST: '/srv/cortex/web' });
    expect(config.DATA_DIR).toBe(resolve(repoRoot, 'var/cortex'));
    expect(config.WEB_DIST).toBe('/srv/cortex/web');
  });
  it('reads PORT and HOST from the environment', () => {
    expect(loadConfig({ ...valid, PORT: '4000', HOST: '0.0.0.0' })).toMatchObject({ PORT: 4000, HOST: '0.0.0.0' });
  });
  it.each(['BETTER_AUTH_SECRET', 'PHRASE_PEPPER'] as const)('fails with a remediation hint when %s is missing', (key) => {
    const env: Record<string, string | undefined> = { ...valid, [key]: undefined };
    expect(() => loadConfig(env)).toThrow(new RegExp(`${key}.*openssl rand -base64 48`));
  });
  it.each(['BETTER_AUTH_SECRET', 'PHRASE_PEPPER'] as const)('fails with a remediation hint when %s is too short', (key) => {
    expect(() => loadConfig({ ...valid, [key]: 'short' })).toThrow(new RegExp(`${key} must be 32\\+ chars.*openssl rand -base64 48`));
  });
});
