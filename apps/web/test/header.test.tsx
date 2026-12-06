import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import i18next from 'i18next';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { initI18n, setLocale } from '@cortex/platform-i18n';
import { ChromeThemeContext, type ChromeTheme, type HeaderApp } from '@cortex/platform-ui';
import { Header } from '../src/Header';
import { ChromeFrame } from '../src/ChromeFrame';

beforeAll(async () => { await initI18n('pl'); });
const store = new Map<string, string>();
beforeEach(() => {
  store.clear();
  vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v); } });
});
afterEach(async () => { cleanup(); await setLocale('pl'); vi.unstubAllGlobals(); });

interface Opts { me?: { name?: string; isAnonymous: boolean } | null; path?: string; themeClass?: string | null; headerApp?: HeaderApp | null }

function renderHeader({ me = null, path = '/', themeClass = null, headerApp = null }: Opts = {}) {
  const qc = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false } } });
  qc.setQueryData(['me'], me ? { id: 'u1', name: 'Ewa', ...me } : null);
  const chrome: ChromeTheme = { themeClass, setThemeClass: () => undefined, headerApp, setHeaderApp: () => undefined };
  const view = render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[path]} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <ChromeThemeContext.Provider value={chrome}><ChromeFrame><Header /></ChromeFrame></ChromeThemeContext.Provider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return { qc, ...view };
}

const trigger = () => screen.getByRole('button', { expanded: false }) as HTMLButtonElement;
const open = () => fireEvent.click(screen.getByRole('button', { name: /Menu|Ewa|Gość/ }));
const aporia = (isAdmin: boolean): HeaderApp => ({ slug: 'aporia', isAdmin, brand: 'APORIA', Actions: () => <a href="/aporia/start">Akcje</a> });

describe('Header menu', () => {
  it('is collapsed by default: no language or theme buttons until the trigger is clicked', () => {
    renderHeader({ themeClass: 'test-theme' });
    expect(screen.queryByRole('button', { name: 'EN' })).toBeNull();
    expect(screen.queryByRole('group', { name: 'Motyw' })).toBeNull();
    expect(trigger().getAttribute('aria-expanded')).toBe('false');
    expect(trigger().className).toMatch(/\bmin-h-11\b/);
  });

  it.each([
    ['an account', { name: 'Ewa', isAnonymous: false }, 'Ewa'],
    ['a guest', { isAnonymous: true }, 'Gość'],
    ['signed out', null, 'Menu'],
  ] as const)('labels the trigger for %s', (_label, me, text) => {
    renderHeader({ me });
    const button = screen.getByRole('button', { name: text });
    expect(button.textContent).toContain(text);
    expect(button.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
    expect(button.querySelector('span')?.className).toMatch(/\bhidden\b.*\bsm:inline\b/);
  });

  it('keeps the same accessible name below sm, where the text is hidden', () => {
    renderHeader({ me: { name: 'Ewa', isAnonymous: false } });
    expect(screen.getByRole('button', { name: 'Ewa' }).getAttribute('aria-label')).toBe('Ewa');
  });

  it('opens a panel with pressed-state language buttons and wires aria-controls', () => {
    renderHeader();
    open();
    const button = screen.getByRole('button', { name: 'Menu' });
    expect(button.getAttribute('aria-expanded')).toBe('true');
    expect(document.getElementById(button.getAttribute('aria-controls') ?? '')).not.toBeNull();
    const group = screen.getByRole('group', { name: 'Język' });
    expect(Array.from(group.querySelectorAll('button')).every((b) => b.hasAttribute('aria-pressed') && /\bmin-h-11\b/.test(b.className))).toBe(true);
  });

  it('shows the theme group on an app route and not otherwise', () => {
    renderHeader({ themeClass: 'test-theme', path: '/aporia' });
    open();
    const buttons = Array.from(screen.getByRole('group', { name: 'Motyw' }).querySelectorAll('button'));
    expect(buttons.map((b) => b.textContent)).toEqual(['Auto', 'Jasny', 'Ciemny']);
    expect(buttons[0]?.getAttribute('aria-pressed')).toBe('true');
  });

  it('has no theme group on a neutral page', () => {
    renderHeader({ themeClass: null, path: '/' });
    open();
    expect(screen.queryByRole('group', { name: 'Motyw' })).toBeNull();
  });

  it('stores the theme choice and sets data-theme on the chrome wrapper', () => {
    const { container } = renderHeader({ themeClass: 'test-theme' });
    open();
    fireEvent.click(screen.getByRole('button', { name: 'Ciemny' }));
    expect(store.get('cortex.theme')).toBe('dark');
    expect(container.firstElementChild?.getAttribute('data-theme')).toBe('dark');
    expect(screen.getByRole('button', { name: 'Ciemny' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('button', { name: 'Ciemny' })).toBeTruthy();
  });

  it('shows Administracja to an app admin only', () => {
    renderHeader({ headerApp: aporia(true), path: '/aporia' });
    open();
    expect(screen.getByRole('link', { name: 'Administracja' }).getAttribute('href')).toBe('/aporia/admin');
    cleanup();
    renderHeader({ headerApp: aporia(false), path: '/aporia' });
    open();
    expect(screen.queryByRole('link', { name: 'Administracja' })).toBeNull();
    cleanup();
    renderHeader({ headerApp: null, path: '/' });
    open();
    expect(screen.queryByRole('link', { name: 'Administracja' })).toBeNull();
  });

  it('renders Administracja as a full-width 44 px menu row like Wyloguj, not a bare text link', () => {
    renderHeader({ me: { name: 'Ewa', isAnonymous: false }, headerApp: aporia(true), path: '/aporia' });
    open();
    const admin = screen.getByRole('link', { name: 'Administracja' }).className.split(' ');
    for (const c of ['flex', 'min-h-11', 'w-full', 'rounded-md', 'px-4', 'font-medium', 'ring-1']) expect(admin).toContain(c);
    expect(admin).not.toContain('underline');
  });

  it('reads the sign-out error colour from --chrome-alert with a neutral fallback, so it passes AA on the dark app header', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('{}', { status: 500 })));
    renderHeader({ me: { name: 'Ewa', isAnonymous: false } });
    open();
    fireEvent.click(screen.getByRole('button', { name: 'Wyloguj' }));
    const alert = await screen.findByRole('alert');
    expect(alert.className).toContain('text-[color:var(--chrome-alert,#b91c1c)]');
    expect(alert.className).not.toContain('text-red-700');
  });

  it('renders the language buttons and the account label at 16 px', () => {
    renderHeader({ me: { name: 'Ewa', isAnonymous: false } });
    expect(screen.getByRole('button', { name: 'Ewa' }).querySelector('span')?.className).toContain('text-base');
    open();
    for (const b of Array.from(screen.getByRole('group', { name: 'Język' }).querySelectorAll('button'))) {
      expect(b.className).toMatch(/\btext-base\b/);
      expect(b.className).toMatch(/\bmin-h-11\b/);
    }
  });

  it('closes the panel when Administracja is followed', () => {
    renderHeader({ headerApp: aporia(true), path: '/aporia' });
    open();
    fireEvent.click(screen.getByRole('link', { name: 'Administracja' }));
    expect(screen.queryByRole('group', { name: 'Język' })).toBeNull();
  });

  it('switches language, updates <html lang> and keeps the panel open', async () => {
    renderHeader();
    open();
    fireEvent.click(screen.getByRole('button', { name: 'EN' }));
    await waitFor(() => expect(i18next.language).toBe('en'));
    expect(document.documentElement.lang).toBe('en');
    expect(screen.getByRole('group', { name: 'Language' })).toBeTruthy();
  });

  it('closes on Escape and focuses the trigger', () => {
    renderHeader();
    open();
    fireEvent.keyDown(screen.getByRole('group', { name: 'Język' }), { key: 'Escape' });
    expect(screen.queryByRole('group', { name: 'Język' })).toBeNull();
    expect(document.activeElement).toBe(trigger());
  });

  it('closes on a pointer-down outside', () => {
    renderHeader();
    open();
    fireEvent.pointerDown(document.body);
    expect(screen.queryByRole('group', { name: 'Język' })).toBeNull();
  });

  it('has no sign-out when signed out', () => {
    renderHeader();
    open();
    expect(screen.queryByRole('button', { name: 'Wyloguj' })).toBeNull();
  });

  it('signs out an account directly, clears cached data and closes', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response('{}', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const { qc } = renderHeader({ me: { name: 'Ewa', isAnonymous: false } });
    open();
    fireEvent.click(screen.getByRole('button', { name: 'Wyloguj' }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith('/api/auth/sign-out', expect.objectContaining({ method: 'POST' })));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Wyloguj' })).toBeNull());
    expect(qc.getQueryData(['me'])).toBeNull();
  });

  it('asks a guest to keep the phrase, and Zostań keeps them signed in', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response('{}', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    renderHeader({ me: { isAnonymous: true } });
    open();
    fireEvent.click(screen.getByRole('button', { name: 'Wyloguj' }));
    expect(screen.getByText(/Zachowaj swoją frazę/)).toBeTruthy();
    expect(fetchMock).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Zostań' }));
    expect(screen.queryByText(/Zachowaj swoją frazę/)).toBeNull();
    expect(screen.getByRole('button', { name: 'Wyloguj' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Wyloguj' }));
    fireEvent.click(screen.getByRole('button', { name: 'Wyloguj mimo to' }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
  });
});

describe('Header app area', () => {
  it('shows the logo as an aria-hidden mask and the brand as a link home, with the app actions when signed in', () => {
    renderHeader({ me: { name: 'Ewa', isAnonymous: false }, headerApp: aporia(false), path: '/aporia' });
    const home = screen.getByRole('link', { name: 'APORIA' });
    expect(home.getAttribute('href')).toBe('/aporia');
    expect(home.className).toMatch(/\bmin-h-11\b/);
    const logo = home.querySelector('span[aria-hidden="true"]') as HTMLElement;
    expect(logo.className).toContain('bg-current');
    expect(`${logo.getAttribute('style')} ${logo.className}`).toContain('/apps/aporia/icon.svg');
    expect(screen.getByRole('link', { name: 'Akcje' })).toBeTruthy();
  });

  it('shows no app actions when signed out', () => {
    renderHeader({ headerApp: aporia(false), path: '/aporia' });
    expect(screen.getByRole('link', { name: 'APORIA' })).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Akcje' })).toBeNull();
  });

  it('shows no brand on a neutral page', () => {
    renderHeader({ me: { name: 'Ewa', isAnonymous: false } });
    expect(screen.queryByRole('link', { name: 'APORIA' })).toBeNull();
  });
});
