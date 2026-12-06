import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter, useRoutes, type RouteObject } from 'react-router-dom';
import appWeb from '../../src/web/index';

afterEach(cleanup);

function Routes({ routes }: { routes: RouteObject[] }) {
  return useRoutes(routes);
}

describe('APORIA visual profile', () => {
  it('declares the theme class for the host chrome wrapper and routes every user page', () => {
    expect(appWeb.themeClass).toBe('aporia-theme');
    const [layout] = appWeb.routes;
    expect(layout?.children?.map((r) => (r.index ? '' : r.path))).toEqual(['', 'start', 's/:id', 'journal', 'journal/:id']);
    const routes: RouteObject[] = [{ element: layout?.element, children: [{ path: 'journal', element: <p>page</p> }] }];
    render(<MemoryRouter initialEntries={['/journal']} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}><Routes routes={routes} /></MemoryRouter>);
    expect(screen.getByText('page').closest('.aporia-theme')).toBeNull();
  });

  it.each(['pages', 'components'])('uses no light-theme utilities in src/web/%s, subfolders included', (dir) => {
    const root = resolve(import.meta.dirname, '../../src/web', dir);
    const offenders = (readdirSync(root, { recursive: true }) as string[])
      .filter((f) => f.endsWith('.tsx'))
      .filter((f) => /\b(text|bg|border|ring|divide|outline|fill|stroke)-(stone|white|amber|red)-?\d*/.test(readFileSync(resolve(root, f), 'utf8')));
    expect(offenders).toEqual([]);
  });
});
