import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import appWeb from '@cortex/app-aporia/web';
import { screens } from '../screens/list';

const root = join(import.meta.dirname, '..', '..');
const read = (rel: string) => readFileSync(join(root, rel), 'utf8');
const registered = new Set(screens.map((s) => s.route));
const missing = (routes: string[]) => routes.filter((r) => !registered.has(r));

const appRoutes = (appWeb.routes[0]?.children ?? []).map((r) => (r.index ? '/aporia' : `/aporia/${r.path}`));
const appAdminRoutes = appWeb.adminRoutes.map((r) => `/aporia/admin/${r.path}`);
const platformAdminTabs = ['/aporia/admin', ...[...read('apps/web/src/admin/AdminShell.tsx').matchAll(/to: `\$\{base\}\/(\w+)`/g)].map((m) => `/aporia/admin/${m[1]}`)];
const platformRoutes = [...read('apps/web/src/App.tsx').matchAll(/<Route path="([^"]+)"/g)]
  .map((m) => m[1] ?? '')
  .filter((p) => !p.includes('*'))
  .map((p) => p.replace(':slug', 'aporia'));

describe('screen registry', () => {
  it('finds the route lists it is checked against', () => {
    expect(appRoutes).toHaveLength(5);
    expect(appAdminRoutes).toHaveLength(5);
    expect(platformAdminTabs).toEqual(['/aporia/admin', '/aporia/admin/links', '/aporia/admin/ai', '/aporia/admin/prompts']);
    expect(platformRoutes).toEqual(['/', '/login', '/no-access', '/aporia/welcome', '/aporia/restore']);
  });
  it('covers every APORIA route', () => { expect(missing(appRoutes)).toEqual([]); });
  it('covers every APORIA admin route', () => { expect(missing(appAdminRoutes)).toEqual([]); });
  it('covers every platform admin tab', () => { expect(missing(platformAdminTabs)).toEqual([]); });
  it('covers every platform route', () => { expect(missing(platformRoutes)).toEqual([]); });
  it('covers every role', () => {
    expect(new Set(screens.map((s) => s.role))).toEqual(new Set(['signed-out', 'member', 'app-admin', 'superadmin']));
  });
  it('uses unique ids', () => {
    const ids = screens.map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});
