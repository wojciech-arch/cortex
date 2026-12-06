import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { initI18n } from '@cortex/platform-i18n';
import type { AppWeb } from '@cortex/platform-ui';
import { AdminShell } from '../src/admin/AdminShell';

beforeAll(async () => { await initI18n('pl'); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

function Boom(): JSX.Element { throw new Error('kaput'); }
const appWeb: AppWeb = {
  routes: [],
  adminRoutes: [
    { path: 'cards', label: { pl: 'Karty', en: 'Cards' }, element: <p>cards page</p> },
    { path: 'stats', label: { pl: 'Statystyki', en: 'Stats' }, element: <p>stats page</p> },
    { path: 'boom', label: { pl: 'Awaria', en: 'Boom' }, element: <Boom /> },
  ],
  locales: { pl: async () => ({}), en: async () => ({}) },
};
const apps = { demo: async () => ({ default: appWeb }) };
const future = { v7_startTransition: true, v7_relativeSplatPath: true } as const;
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

function renderAt(path: string) {
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[path]} future={future}>
        <Routes>
          <Route path="/login" element={<p>login page</p>} />
          <Route path="/:slug/admin/*" element={<AdminShell apps={apps} />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('AdminShell access', () => {
  it('shows a localized no-access screen on 403 and renders no panels', async () => {
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async () => json({ code: 'forbidden', message: 'SERVER-DETAIL' }, 403)));
    renderAt('/demo/admin');
    expect(await screen.findByText(/Nie masz dostępu do administracji/)).toBeTruthy();
    expect(screen.queryByRole('navigation')).toBeNull();
    expect(screen.queryByText(/SERVER-DETAIL/)).toBeNull();
  });

  it('redirects to /login on 401', async () => {
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async () => json({ code: 'signed-out', message: 'x' }, 401)));
    renderAt('/demo/admin');
    expect(await screen.findByText('login page')).toBeTruthy();
  });

  it('renders panels and app admin routes for an admin', async () => {
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async () => json({ members: [], anonymousCount: 2 })));
    renderAt('/demo/admin/stats');
    expect(await screen.findByText('stats page')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Statystyki' })).toBeTruthy();
  });

  it('contains a crashing app admin route and keeps the navigation', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async () => json({ members: [], anonymousCount: 0 })));
    renderAt('/demo/admin/boom');
    expect(await screen.findByText(/Ta aplikacja napotkała błąd/)).toBeTruthy();
    expect(screen.queryByText(/kaput/)).toBeNull();
    expect(screen.getByRole('link', { name: 'Statystyki' })).toBeTruthy();
  });

  it('keeps nav links absolute so navigating between panels works and marks the current one', async () => {
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async (url: string) =>
      url.endsWith('/ai') ? json({ tasks: [], budgetUsd: 1, spentUsd: 0, usage: [] }) : url.endsWith('/share-links') ? json({ links: [] }) : json({ members: [], anonymousCount: 0 })));
    renderAt('/demo/admin');
    fireEvent.click(await screen.findByRole('link', { name: 'Linki' }));
    expect((await screen.findByRole('link', { name: 'Linki' })).getAttribute('aria-current')).toBe('page');
    fireEvent.click(screen.getByRole('link', { name: 'AI' }));
    expect(await screen.findByLabelText('Budżet miesięczny (USD)')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'AI' }).getAttribute('aria-current')).toBe('page');
    expect(screen.getByRole('link', { name: 'Członkowie' }).getAttribute('aria-current')).toBeNull();
    fireEvent.click(screen.getByRole('link', { name: 'Statystyki' }));
    expect(await screen.findByText('stats page')).toBeTruthy();
  });

  it('links back to the app, lists every section in a labelled select and navigates with it', async () => {
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async (url: string) => (url === '/api/me' ? json({ user: { id: 'u1', name: 'U', isSuperadmin: false, isAnonymous: false } }) : json({ members: [], anonymousCount: 0 }))));
    renderAt('/demo/admin');
    const back = await screen.findByRole('link', { name: '← Wróć do aplikacji' });
    expect(back.getAttribute('href')).toBe('/demo');
    expect(back.className).toMatch(/\bmin-h-11\b/);
    const select = screen.getByLabelText('Sekcja') as HTMLSelectElement;
    expect(Array.from(select.options).map((o) => o.text)).toEqual(['Członkowie', 'Linki', 'AI', 'Prompty', 'Karty', 'Statystyki', 'Awaria']);
    expect(select.value).toBe('/demo/admin');
    fireEvent.change(select, { target: { value: '/demo/admin/cards' } });
    expect(await screen.findByText('cards page')).toBeTruthy();
    expect((screen.getByLabelText('Sekcja') as HTMLSelectElement).value).toBe('/demo/admin/cards');
    expect(screen.getByRole('link', { name: 'Karty' }).getAttribute('aria-current')).toBe('page');
  });

  it('shows the tab row from 768 px, with 44 px text-base tabs', async () => {
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async (url: string) => (url === '/api/me' ? json({ user: { id: 'u1', name: 'U', isSuperadmin: false, isAnonymous: false } }) : json({ members: [], anonymousCount: 0 }))));
    renderAt('/demo/admin');
    const tab = await screen.findByRole('link', { name: 'Linki' });
    expect(tab.className).toMatch(/\bmin-h-11\b/);
    expect(tab.className).toMatch(/\btext-base\b/);
    expect(tab.closest('nav')?.className).toMatch(/\bhidden\b.*\bmd:flex\b/);
    expect((screen.getByLabelText('Sekcja').closest('label'))?.className).toMatch(/\bmd:hidden\b/);
  });

  it('keeps panels mounted when a later refetch fails transiently', async () => {
    let calls = 0;
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async () => {
      calls += 1;
      return calls === 1 ? json({ members: [], anonymousCount: 3 }) : json({ code: 'x', message: 'y' }, 500);
    }));
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/demo/admin/stats']} future={future}>
          <Routes><Route path="/:slug/admin/*" element={<AdminShell apps={apps} />} /></Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );
    expect(await screen.findByText('stats page')).toBeTruthy();
    await qc.refetchQueries({ queryKey: ['admin', 'demo', 'members'] });
    await waitFor(() => expect(calls).toBe(2));
    expect(screen.getByText('stats page')).toBeTruthy();
  });
});
