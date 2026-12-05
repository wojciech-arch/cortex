import { describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const script = join(resolve(dirname(fileURLToPath(import.meta.url)), '..'), 'check-health.mjs');
const run = (body: string) => spawnSync(process.execPath, [script, body], { encoding: 'utf8' });

describe('check-health.mjs', () => {
  it('passes when every app is ok', () => {
    expect(run(JSON.stringify({ ok: true, apps: { aporia: 'ok', other: 'ok' } })).status).toBe(0);
  });
  it('fails and names each app that is not ok', () => {
    const r = run(JSON.stringify({ ok: true, apps: { aporia: 'unavailable', other: 'ok' } }));
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/aporia is unavailable/);
    expect(r.stderr).not.toMatch(/other/);
    expect(r.stderr).toMatch(/pm2 logs cortex/);
  });
  it.each(['not json', '', JSON.stringify({ ok: true }), JSON.stringify({ ok: false, apps: {} })])('fails on an unexpected body %j', (body) => {
    const r = run(body);
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/\[deploy\]/);
  });
});
