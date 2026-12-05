import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const { apps } = require('../../ecosystem.config.cjs') as { apps: { name: string; exec_mode?: string; node_args?: string }[] };

describe('ecosystem.config.cjs', () => {
  it('runs cortex in fork mode, because pm2 cluster mode drops node_args and with it --env-file', () => {
    const cortex = apps.find((a) => a.name === 'cortex');
    expect(cortex?.exec_mode).toBe('fork');
    expect(cortex?.node_args).toContain('--env-file=.env');
  });
});
