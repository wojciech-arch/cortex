import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import i18next from 'i18next';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { initI18n, setLocale } from '@cortex/platform-i18n';
import { ChromeThemeContext } from '@cortex/platform-ui';
import { Header } from '../src/Header';
import { ChromeFrame } from '../src/ChromeFrame';

beforeAll(async () => { await initI18n('pl'); });
const store = new Map<string, string>();
beforeEach(() => {
  store.clear();
  vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v); } });
});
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

  it('gives the language buttons a 44px touch target', () => {
    renderHeader(null);
    for (const name of ['PL', 'EN']) expect(screen.getByRole('button', { name }).className).toMatch(/\bmin-h-11\b/);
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

  describe('theme switch', () => {
    function renderFramed(themeClass: string | null) {
      const qc = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false } } });
      qc.setQueryData(['me'], null);
      return render(
        <QueryClientProvider client={qc}>
          <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
            <ChromeThemeContext.Provider value={{ themeClass, setThemeClass: () => undefined }}>
              <ChromeFrame><Header /></ChromeFrame>
            </ChromeThemeContext.Provider>
          </MemoryRouter>
        </QueryClientProvider>,
      );
    }

    it('offers three pressed-state buttons when the app has a theme class', () => {
      renderFramed('test-theme');
      const group = screen.getByRole('group', { name: 'Motyw' });
      const buttons = Array.from(group.querySelectorAll('button'));
      expect(buttons.map((b) => b.textContent)).toEqual(['Auto', 'Jasny', 'Ciemny']);
      expect(buttons.every((b) => b.hasAttribute('aria-pressed'))).toBe(true);
      expect(buttons.every((b) => /\bmin-h-11\b/.test(b.className))).toBe(true);
      expect(buttons[0]?.getAttribute('aria-pressed')).toBe('true');
    });

    it('stores the choice and sets data-theme on the chrome wrapper', () => {
      const { container } = renderFramed('test-theme');
      fireEvent.click(screen.getByRole('button', { name: 'Ciemny' }));
      expect(store.get('cortex.theme')).toBe('dark');
      const wrapper = container.firstElementChild;
      expect(wrapper?.className).toBe('test-theme');
      expect(wrapper?.getAttribute('data-theme')).toBe('dark');
      expect(screen.getByRole('button', { name: 'Ciemny' }).getAttribute('aria-pressed')).toBe('true');
    });

    it('renders no switch without a theme class', () => {
      const { container } = renderFramed(null);
      expect(screen.queryByRole('group', { name: 'Motyw' })).toBeNull();
      expect(container.firstElementChild?.hasAttribute('data-theme')).toBe(false);
    });
  });
});
