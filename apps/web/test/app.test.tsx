import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { initI18n } from '@cortex/platform-i18n';
import { App } from '../src/App';

beforeAll(async () => { await initI18n('pl'); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const renderApp = () => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter initialEntries={['/']} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}><App /></MemoryRouter>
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
  it('offers a signed-out phrase user the way back to their journal next to the admin login', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ code: 'signed-out', message: 'x' }), { status: 401 })));
    renderApp();
    const restore = await screen.findByRole('link', { name: 'Mam już dziennik' });
    expect(restore.getAttribute('href')).toBe('/aporia/restore');
    expect(screen.getByRole('link', { name: /konto administratora/ }).getAttribute('href')).toBe('/login');
  });
});
