import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { addAppNamespace, initI18n } from '@cortex/platform-i18n';
import { aporiaPl } from '../../src/web/locales/pl';
import { aporiaEn } from '../../src/web/locales/en';
import { Start } from '../../src/web/pages/Start';

// changeLanguage, not setLocale: setLocale also persists to localStorage, which Node warns about under jsdom.
let i18n: Awaited<ReturnType<typeof initI18n>>;
beforeAll(async () => {
  i18n = await initI18n('pl');
  await addAppNamespace('aporia', { pl: async () => aporiaPl, en: async () => aporiaEn }, 'en');
});
afterEach(async () => { cleanup(); vi.unstubAllGlobals(); await i18n.changeLanguage('pl'); });

const homeData = {
  spreads: [{ id: 1, slug: 'pojedynczy-wglad', cardCount: 1, name: 'Pojedynczy wgląd', purpose: 'p1', positions: [] }],
  drawableCount: 25, openSessionId: null, checkins: [], sessionsLeftToday: 3, manifest: [], contentLanguage: 'pl', fallback: false,
};
const EN_NOTICE = 'The deck is not fully translated yet. Missing texts appear in the original version (language: Polish).';
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const mount = () => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter initialEntries={['/aporia/start']} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <Routes><Route path="/aporia/start" element={<Start />} /></Routes>
    </MemoryRouter>
  </QueryClientProvider>,
);
const textarea = () => screen.getByRole('textbox') as HTMLTextAreaElement;
const drawButton = (name: string) => screen.getByRole('button', { name }) as HTMLButtonElement;

describe('Start', () => {
  it('describes the disabled draw button with a live hint of how many characters are missing', async () => {
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async () => json(homeData)));
    mount();
    await screen.findByLabelText(/Pojedynczy wgląd/);
    fireEvent.change(textarea(), { target: { value: 'abc' } });
    const draw = drawButton(aporiaPl.start.draw);
    expect(draw.disabled).toBe(true);
    const hint = document.getElementById(draw.getAttribute('aria-describedby') ?? '');
    expect(hint?.textContent).toBe('Napisz jeszcze 17 znaków (minimum 20).');
    expect(hint?.getAttribute('aria-live') ?? hint?.getAttribute('role')).toMatch(/polite|status/);
    fireEvent.change(textarea(), { target: { value: 'a'.repeat(25) } });
    expect(draw.disabled).toBe(false);
    expect(draw.getAttribute('aria-describedby')).toBeNull();
  });

  it('names polski as the main language in the notice, and shows it only when the server reports a fallback', async () => {
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async () => json({ ...homeData, fallback: true })));
    mount();
    await screen.findByLabelText(/Pojedynczy wgląd/);
    expect(screen.getByText('Talia nie jest jeszcze w pełni przetłumaczona. Brakujące teksty pokażemy w wersji oryginalnej (język: polski).')).toBeTruthy();
    cleanup();
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async () => json(homeData)));
    mount();
    await screen.findByLabelText(/Pojedynczy wgląd/);
    expect(screen.queryByText(/Talia nie jest jeszcze w pełni przetłumaczona/)).toBeNull();
  });

  it('names angielski when the main language is en', async () => {
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async () => json({ ...homeData, contentLanguage: 'en', fallback: true })));
    mount();
    expect(await screen.findByText(/\(język: angielski\)\.$/)).toBeTruthy();
  });

  it('hides the notice for an English UI once the deck is complete in English', async () => {
    await i18n.changeLanguage('en');
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async () => json(homeData)));
    mount();
    await screen.findByLabelText(/Pojedynczy wgląd/);
    expect(screen.queryByText(EN_NOTICE)).toBeNull();
  });

  it('gives the hint in English for an English UI, says untranslated cards are Polish, and keeps the draw button', async () => {
    await i18n.changeLanguage('en');
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async () => json({ ...homeData, fallback: true })));
    mount();
    await screen.findByLabelText(/Pojedynczy wgląd/);
    expect(screen.getByText(EN_NOTICE)).toBeTruthy();
    fireEvent.change(textarea(), { target: { value: 'a'.repeat(19) } });
    const draw = drawButton(aporiaEn.start.draw);
    expect(document.getElementById(draw.getAttribute('aria-describedby') ?? '')?.textContent).toBe('Write 1 more character (minimum 20).');
  });

  it('blocks text over 2000 characters with maxLength and says so next to the counter', async () => {
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async () => json(homeData)));
    mount();
    await screen.findByLabelText(/Pojedynczy wgląd/);
    expect(textarea().maxLength).toBe(2000);
    expect(screen.queryByText(aporiaPl.start.atLimit)).toBeNull();
    fireEvent.change(textarea(), { target: { value: 'a'.repeat(2000) } });
    expect(screen.getByText('2000 / 2000')).toBeTruthy();
    expect(screen.getByText(aporiaPl.start.atLimit)).toBeTruthy();
  });

  it('has no navigation row of its own', async () => {
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async () => json(homeData)));
    mount();
    await screen.findByLabelText(/Pojedynczy wgląd/);
    expect(screen.queryByRole('navigation')).toBeNull();
  });

  it('fits a 375 px phone: full-width 16 px textarea, 44 px links and button', async () => {
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async () => json(homeData)));
    mount();
    await screen.findByLabelText(/Pojedynczy wgląd/);
    expect(textarea().className).toMatch(/(^|\s)w-full(\s|$)/);
    expect(textarea().className).toMatch(/(^|\s)text-base(\s|$)/);
    expect(drawButton(aporiaPl.start.draw).className).toMatch(/(^|\s)min-h-11(\s|$)/);
    for (const link of screen.queryAllByRole('link')) expect(link.className).toMatch(/(^|\s)min-h-11(\s|$)/);
  });

  it('shows each spread description as 16 px body text', async () => {
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async () => json(homeData)));
    mount();
    await screen.findByLabelText(/Pojedynczy wgląd/);
    expect(screen.getByText('p1').className.split(' ')).toContain('text-base');
  });
});
