import { describe, expect, it } from 'vitest';
import { isAbsolute } from 'node:path';
import { loadConfig } from '../src/config';

const valid = { CORTEX_BASE_URL: 'http://localhost:3101', BETTER_AUTH_SECRET: 'a'.repeat(32), PHRASE_PEPPER: 'b'.repeat(32) };

describe('loadConfig', () => {
  it('accepts a complete environment and resolves paths from the repo root', () => {
    const config = loadConfig(valid);
    expect(config.PORT).toBe(3101);
    expect(isAbsolute(config.DATA_DIR)).toBe(true);
    expect(config.DATA_DIR.endsWith('/data')).toBe(true);
  });
  it.each(['BETTER_AUTH_SECRET', 'PHRASE_PEPPER'] as const)('fails with a remediation hint when %s is missing', (key) => {
    const env: Record<string, string | undefined> = { ...valid, [key]: undefined };
    expect(() => loadConfig(env)).toThrow(new RegExp(`${key}.*openssl rand -base64 48`));
  });
  it.each(['BETTER_AUTH_SECRET', 'PHRASE_PEPPER'] as const)('fails with a remediation hint when %s is too short', (key) => {
    expect(() => loadConfig({ ...valid, [key]: 'short' })).toThrow(new RegExp(`${key} must be 32\\+ chars.*openssl rand -base64 48`));
  });
});
