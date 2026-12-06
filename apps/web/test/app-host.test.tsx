import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi, beforeAll } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Link, MemoryRouter, Outlet, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { initI18n } from '@cortex/platform-i18n';
import { ChromeThemeContext, useAppChrome, useChromeTheme, type AppWeb, type HeaderApp } from '@cortex/platform-ui';
import { AppHost } from '../src/pages/AppHost';

beforeAll(async () => { await initI18n('pl'); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

function Boom(): JSX.Element { throw new Error('kaput'); }
function Counter() {
  const [n, setN] = useState(0);
  return <div><button onClick={() => setN(n + 1)}>count {n}</button><Link to="/demo/stateful/b">go b</Link><Outlet /></div>;
}
const appWeb: AppWeb = {
  routes: [
    { path: 'stateful', element: <Counter />, children: [{ path: 'a', element: <p>child a</p> }, { path: 'b', element: <p>child b</p> }] },
    { path: '/', element: <div><p>home</p><Link to="/demo/boom">go boom</Link></div> },
    { path: 'boom', element: <div><Boom /></div> },
    { path: 'other', element: <p>other</p> },
  ],
  adminRoutes: [],
  locales: { pl: async () => ({}), en: async () => ({}) },
};

function ThemeProbe({ children }: { children: React.ReactNode }) {
  const [themeClass, setThemeClass] = useState<string | null>(null);
  const [headerApp, setHeaderApp] = useState<HeaderApp | null>(null);
  return (
    <ChromeThemeContext.Provider value={{ themeClass, setThemeClass, headerApp, setHeaderApp }}>
      <div data-testid="chrome" className={themeClass ?? undefined}>{children}</div>
    </ChromeThemeContext.Provider>
  );
}
function ChromeClass() {
  return <p data-testid="seen">{useChromeTheme().themeClass ?? 'none'}</p>;
}

const future = { v7_startTransition: true, v7_relativeSplatPath: true } as const;
const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });
const stubApi = (role: string | null) => vi.stubGlobal('fetch', vi.fn(async (url: string) => (
  url === '/api/me' ? json({ user: { id: 'u1', name: 'U', isSuperadmin: false, isAnonymous: false } })
    : json({ apps: role ? [{ slug: 'demo', name: { pl: 'D', en: 'D' }, description: { pl: '', en: '' }, icon: '', access: 'open', role }] : [] })
)));
const renderAt = (path: string) => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter initialEntries={[path]} future={future}>
      <Routes>
        <Route path="/:slug/*" element={<AppHost apps={{ demo: async () => ({ default: appWeb }) }} />} />
      </Routes>
      <Link to="/demo/other">leave</Link>
    </MemoryRouter>
  </QueryClientProvider>,
);

describe('AppHost', () => {
  beforeEach(() => stubApi(null));
  it('renders no separate admin bar, and tells the app who is an admin', async () => {
    stubApi('admin');
    function Probe() { const c = useAppChrome(); return <p>chrome {c.slug} {String(c.isAdmin)}</p>; }
    const own: AppWeb = { ...appWeb, routes: [{ path: '/', element: <Probe /> }] };
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={['/demo']} future={future}>
          <Routes><Route path="/:slug/*" element={<AppHost apps={{ demo: async () => ({ default: own }) }} />} /></Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );
    expect(await screen.findByText('chrome demo false')).toBeTruthy();
    expect(await screen.findByText('chrome demo true')).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Administracja' })).toBeNull();
  });
  it('publishes the app to the header while mounted, with the admin flag, and clears it on leaving', async () => {
    stubApi('admin');
    const branded: AppWeb = { ...appWeb, brand: 'DEMO', HeaderActions: () => <p>demo actions</p> };
    function Seen() { const h = useChromeTheme().headerApp; return <p data-testid="header-app">{h ? `${h.slug} ${h.brand} ${String(h.isAdmin)} ${h.Actions ? 'actions' : 'none'}` : 'none'}</p>; }
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={['/demo']} future={future}>
          <ThemeProbe>
            <Routes>
              <Route path="/:slug/*" element={<AppHost apps={{ demo: async () => ({ default: branded }) }} />} />
              <Route path="/away" element={<p>away</p>} />
            </Routes>
            <Seen />
            <Link to="/away">go away</Link>
          </ThemeProbe>
        </MemoryRouter>
      </QueryClientProvider>,
    );
    await waitFor(() => expect(screen.getByTestId('header-app').textContent).toBe('demo DEMO true actions'));
    fireEvent.click(screen.getByText('go away'));
    await screen.findByText('away');
    expect(screen.getByTestId('header-app').textContent).toBe('none');
  });
  it('hides the admin link from members', async () => {
    stubApi('member');
    renderAt('/demo');
    await screen.findByText('home');
    await waitFor(() => expect(vi.mocked(fetch).mock.calls.length).toBeGreaterThan(1));
    expect(screen.queryByRole('link', { name: 'Administracja' })).toBeNull();
  });
  it('puts the app theme class on the chrome wrapper and removes it on unmount', async () => {
    const themed: AppWeb = { ...appWeb, themeClass: 'test-theme' };
    const view = render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={['/demo']} future={future}>
          <ThemeProbe>
            <Routes>
              <Route path="/:slug/*" element={<AppHost apps={{ demo: async () => ({ default: themed }) }} />} />
              <Route path="/away" element={<p>away</p>} />
            </Routes>
            <ChromeClass />
            <Link to="/away">go away</Link>
          </ThemeProbe>
        </MemoryRouter>
      </QueryClientProvider>,
    );
    await screen.findByText('home');
    await waitFor(() => expect(screen.getByTestId('chrome').className).toBe('test-theme'));
    fireEvent.click(view.getByText('go away'));
    await screen.findByText('away');
    expect(screen.getByTestId('chrome').className).toBe('');
    expect(screen.getByTestId('seen').textContent).toBe('none');
  });
  it('never applies the theme class when the route is left before the loader resolves', async () => {
    const themed: AppWeb = { ...appWeb, themeClass: 'test-theme' };
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={['/demo']} future={future}>
          <ThemeProbe>
            <Routes>
              <Route path="/:slug/*" element={<AppHost apps={{ demo: async () => { await gate; return { default: themed }; } }} />} />
              <Route path="/" element={<p>catalogue</p>} />
            </Routes>
            <Link to="/">to catalogue</Link>
          </ThemeProbe>
        </MemoryRouter>
      </QueryClientProvider>,
    );
    fireEvent.click(screen.getByText('to catalogue'));
    await screen.findByText('catalogue');
    release();
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.getByTestId('chrome').className).toBe('');
  });
  it('lazy-loads the app and renders its route', async () => {
    renderAt('/demo');
    expect(await screen.findByText('home')).toBeTruthy();
  });
  it('contains a crashing app route without leaking the error message', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    renderAt('/demo/boom');
    expect(await screen.findByText(/Ta aplikacja napotkała błąd/)).toBeTruthy();
    expect(screen.queryByText(/kaput/)).toBeNull();
  });
  it('clears the crash when the user navigates to another screen', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    renderAt('/demo/boom');
    await screen.findByText(/Ta aplikacja napotkała błąd/);
    screen.getByText('leave').click();
    expect(await screen.findByText('other')).toBeTruthy();
  });
  it('keeps app layout state across navigation inside the app', async () => {
    renderAt('/demo/stateful/a');
    fireEvent.click(await screen.findByText('count 0'));
    expect(screen.getByText('count 1')).toBeTruthy();
    fireEvent.click(screen.getByText('go b'));
    expect(await screen.findByText('child b')).toBeTruthy();
    expect(screen.getByText('count 1')).toBeTruthy();
  });
  it('offers a retry on the crash fallback that re-renders the app', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    renderAt('/demo/boom');
    fireEvent.click(await screen.findByRole('button', { name: /Spróbuj ponownie/ }));
    expect(await screen.findByText(/Ta aplikacja napotkała błąd/)).toBeTruthy();
  });
  it('unknown slug shows not found', async () => {
    renderAt('/nope');
    expect(await screen.findByText(/nope/)).toBeTruthy();
  });
});
