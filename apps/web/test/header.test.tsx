import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import i18next from 'i18next';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { initI18n, setLocale } from '@cortex/platform-i18n';
import { Header } from '../src/Header';

beforeAll(async () => { await initI18n('pl'); });
beforeEach(() => { vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => undefined }); });
afterEach(async () => { cleanup(); await setLocale('pl'); vi.unstubAllGlobals(); });

function renderHeader(me: { isAnonymous: boolean } | null) {
  const qc = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false } } });
  qc.setQueryData(['me'], me);
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}><Header /></MemoryRouter>
    </QueryClientProvider>,
  );
  return qc;
}

describe('Header', () => {
  it('switches language and updates <html lang>', async () => {
    renderHeader(null);
    fireEvent.click(screen.getByRole('button', { name: 'EN' }));
    await waitFor(() => expect(i18next.language).toBe('en'));
    expect(document.documentElement.lang).toBe('en');
    expect(screen.queryByRole('button', { name: /Sign out|Wyloguj/ })).toBeNull();
  });

  it('signs out an admin directly and clears cached data', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response('{}', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const qc = renderHeader({ isAnonymous: false });
    fireEvent.click(screen.getByRole('button', { name: 'Wyloguj' }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith('/api/auth/sign-out', expect.objectContaining({ method: 'POST' })));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Wyloguj' })).toBeNull());
    expect(qc.getQueryData(['me'])).toBeNull();
  });

  it('asks an anonymous user to keep the phrase before signing out', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response('{}', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    renderHeader({ isAnonymous: true });
    fireEvent.click(screen.getByRole('button', { name: 'Wyloguj' }));
    expect(screen.getByText(/Zachowaj swoją frazę/)).toBeTruthy();
    expect(fetchMock).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Wyloguj mimo to' }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
  });
});
