import { describe, expect, it } from 'vitest';
import { renderRegistries } from '../registry';

describe('renderRegistries', () => {
  it('emits imports only for the given apps', () => {
    const { host, web } = renderRegistries([{ slug: 'aporia', pkg: '@cortex/app-aporia' }]);
    expect(host).toContain(`{ slug: 'aporia', load: () => import('@cortex/app-aporia/server') }`);
    expect(web).toContain(`aporia: () => import('@cortex/app-aporia/web')`);
  });
  it('emits empty registries when no app passed', () => {
    const { host, web } = renderRegistries([]);
    expect(host).toContain('= [];');
    expect(web).toContain('= {};');
  });
  it('rejects slugs that would break the generated code', () => {
    expect(() => renderRegistries([{ slug: "a'b", pkg: '@cortex/app-x' }])).toThrow(/slug/);
  });
});
