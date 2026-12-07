import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { initI18n } from '@cortex/platform-i18n';
import { App } from '../src/App';
import { authReturn } from '../src/authReturn';

beforeAll(async () => { await initI18n('pl'); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

function CurrentUrl() {
  const { pathname, search, hash } = useLocation();
  return <span data-testid="url">{pathname}{search}{hash}</span>;
}

const renderApp = (path = '/') => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter initialEntries={[path]} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}><App /><CurrentUrl /></MemoryRouter>
  </QueryClientProvider>,
);

describe('App', () => {
  it('shows an error with retry when /api/me fails, instead of treating the user as signed out', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('offline')));
    renderApp();
    expect(await screen.findByText(/Brak połączenia/)).toBeTruthy();
    expect(screen.getByRole('button', { name: /Spróbuj ponownie/ })).toBeTruthy();
    expect(screen.queryByText(/Potrzebujesz linku/)).toBeNull();
  });
  it('treats a 401 as signed out', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ code: 'signed-out', message: 'x' }), { status: 401 })));
    renderApp();
    expect(await screen.findByText(/Potrzebujesz linku/)).toBeTruthy();
  });
  it('offers phrase recovery and email sign-in to a signed-out visitor', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ code: 'signed-out', message: 'x' }), { status: 401 })));
    renderApp();
    const restore = await screen.findByRole('link', { name: /Odzyskaj dostęp za pomocą frazy \(aporia\)/ });
    expect(restore.getAttribute('href')).toBe('/aporia/restore');
    expect(screen.getByRole('link', { name: /Odzyskaj dostęp za pomocą frazy \(between\)/ }).getAttribute('href')).toBe('/between/restore');
    expect(screen.getByRole('link', { name: 'Zaloguj się e-mailem i hasłem' }).getAttribute('href')).toBe('/login');
  });
});

const json = (body: unknown, status = 200) => Response.json(body, { status });
const guest = () => json({ code: 'signed-out' }, 401);

function serveAccess(authEndpoint: string) {
  let signedIn = false;
  const fetchMock = vi.fn(async (url: string) => {
    if (url === authEndpoint) {
      signedIn = true;
      return json({});
    }
    if (url === '/api/me') return signedIn ? json({ user: { id: 'u1', name: 'A', isAnonymous: authEndpoint.endsWith('/restore') } }) : guest();
    if (url === '/api/catalogue') return json({ apps: [] });
    if (!signedIn) return guest();
    if (url.includes('/home')) return json({ manifest: [], checkins: [] });
    if (url.endsWith('/sessions/s1')) {
      return json({ status: 'closed', spread: { name: 'Zapisany rozkład', positions: [] }, situation: 'Zapisana sytuacja', cards: [], dialog: [] });
    }
    return json({ code: 'not-found' }, 404);
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

async function submitAccess(endpoint: string) {
  if (endpoint.endsWith('/restore')) {
    fireEvent.change(await screen.findByLabelText('Twoja fraza (5 słów)'), { target: { value: 'a b c d e' } });
    fireEvent.click(screen.getByRole('button', { name: 'Otwórz dziennik' }));
  } else {
    fireEvent.change(await screen.findByLabelText('E-mail'), { target: { value: 'reader@example.com' } });
    fireEvent.change(screen.getByLabelText('Hasło'), { target: { value: 'correct password' } });
    fireEvent.click(screen.getByRole('button', { name: 'Zaloguj' }));
  }
}

describe('saved links', () => {
  it.each([
    ['/aporia/s/s1?source=saved#dialog', 'Zaloguj się e-mailem i hasłem', '/api/auth/sign-in/email'],
    ['/aporia/journal/s1?source=saved#note', 'Odzyskaj dostęp za pomocą frazy', '/api/auth/phrase/restore'],
  ])('returns to %s after successful authentication', async (path, option, endpoint) => {
    serveAccess(endpoint);
    renderApp(path);
    fireEvent.click(await screen.findByRole('link', { name: option }));
    await submitAccess(endpoint);

    expect(await screen.findByText('Zapisana sytuacja')).toBeTruthy();
    expect(screen.getByTestId('url').textContent).toBe(path);
  });

  it.each([
    ['/login', '/api/auth/sign-in/email', '/'],
    ['/aporia/restore', '/api/auth/phrase/restore', '/aporia'],
    ['/login?returnTo=%2F%2Foutside.test', '/api/auth/sign-in/email', '/'],
    ['/aporia/restore?returnTo=%2Fother%2Fjournal', '/api/auth/phrase/restore', '/aporia'],
  ])('uses the usual landing page from %s without a valid saved link', async (path, endpoint, expected) => {
    serveAccess(endpoint);
    renderApp(path);
    await submitAccess(endpoint);
    await waitFor(() => expect(screen.getByTestId('url').textContent).toBe(expected));
  });

  it.each([
    ['https://outside.test/path', undefined],
    ['//outside.test/path', undefined],
    ['/\\outside.test/path', undefined],
    ['/aporia/..//outside.test/path', undefined],
    ['/other/journal', 'aporia'],
  ])('rejects unsafe return path %s', (path, slug) => {
    const search = new URLSearchParams({ returnTo: path }).toString();
    expect(authReturn(search, slug)).toBeNull();
  });
});
