import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { addAppNamespace, initI18n } from '@cortex/platform-i18n';
import { aporiaPl } from '../../src/web/locales/pl';
import { aporiaEn } from '../../src/web/locales/en';
import { Home } from '../../src/web/pages/Home';
import { WelcomeNotice } from '../../src/web/pages/WelcomeNotice';

// changeLanguage, not setLocale: setLocale also persists to localStorage, which Node warns about under jsdom.
let i18n: Awaited<ReturnType<typeof initI18n>>;
beforeAll(async () => {
  i18n = await initI18n('pl');
  await addAppNamespace('aporia', { pl: async () => aporiaPl, en: async () => aporiaEn }, 'en');
});
afterEach(async () => { cleanup(); vi.unstubAllGlobals(); await i18n.changeLanguage('pl'); });

const MANIFEST = [
  { title: 'Wewnętrzna sprzeczność potencjału', body: 'Cień nie jest jedynie nadmiarem potencjału.' },
  { title: 'Zjawisko zamiast tożsamości (zmienione)', body: 'Edytowane przez admina.' },
  { title: 'Prawo do nieadekwatności', body: 'Karta nie musi pasować do sytuacji.' },
];
const LANGUAGE_NOTICE = 'The deck is not fully translated yet. Missing texts appear in the original version (language: Polish).';
const homeData = (over: Record<string, unknown> = {}) => ({
  spreads: [], drawableCount: 25, openSessionId: null, checkins: [], sessionsLeftToday: 3, manifest: MANIFEST, contentLanguage: 'pl', fallback: false, ...over,
});
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

/** Routes `GET /home` to `home` and the public `GET /manifest` to the manifest. */
function serve(home: () => Response) {
  const fetchMock = vi.fn().mockImplementation(async (url: string) => (String(url).includes('/manifest') ? json({ manifest: MANIFEST }) : home()));
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

const mount = (element: JSX.Element) => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}><Routes><Route path="/" element={element} /></Routes></MemoryRouter>
  </QueryClientProvider>,
);

const expectManifest = async () => {
  const region = await screen.findByRole('region', { name: aporiaPl.manifest.title });
  for (const m of MANIFEST) {
    expect(within(region).getByText(m.title)).toBeTruthy();
    expect(within(region).getByText(m.body)).toBeTruthy();
  }
};

describe('Home', () => {
  it('shows the start link and the manifest from GET /home, with no language notice in Polish', async () => {
    serve(() => json(homeData()));
    mount(<Home />);
    expect((await screen.findAllByRole('link', { name: 'Nowa sesja' })).length).toBe(1);
    expect(screen.queryByRole('navigation')).toBeNull();
    await expectManifest();
    expect(screen.queryByText(LANGUAGE_NOTICE)).toBeNull();
  });

  it('asks the question as a heading above a Nowa sesja link to the start page', async () => {
    serve(() => json(homeData()));
    mount(<Home />);
    const heading = await screen.findByRole('heading', { level: 2, name: aporiaPl.home.start });
    const cta = screen.getByRole('link', { name: 'Nowa sesja' });
    expect(cta?.getAttribute('href')).toBe('/aporia/start');
    expect(heading.compareDocumentPosition(cta!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('keeps the start link for an English UI and says the cards will appear in Polish', async () => {
    await i18n.changeLanguage('en');
    const fetchMock = serve(() => json(homeData({ fallback: true })));
    mount(<Home />);
    expect(await screen.findByRole('heading', { name: aporiaEn.home.start })).toBeTruthy();
    expect(screen.getByText(LANGUAGE_NOTICE)).toBeTruthy();
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain('locale=en');
  });

  it('shows a signed-out visitor the public landing: tagline, manifest and the way back to a journal', async () => {
    const fetchMock = serve(() => json({ code: 'signed-out', message: 'x' }, 401));
    mount(<Home />);
    await expectManifest();
    expect(screen.getByText(aporiaPl.home.tagline)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Odzyskaj dostęp za pomocą frazy' }).getAttribute('href')).toBe('/aporia/restore');
    expect(screen.getByRole('link', { name: 'Zaloguj się e-mailem i hasłem' }).getAttribute('href')).toBe('/login');
    expect(fetchMock.mock.calls.map((c) => String(c[0]))).toContain('/api/a/aporia/manifest');
  });

  it('shows a signed-in non-member the invitation notice and the public manifest', async () => {
    serve(() => json({ code: 'forbidden', message: 'x' }, 403));
    mount(<Home />);
    expect(await screen.findByText(aporiaPl.home.needInvitation)).toBeTruthy();
    await expectManifest();
  });

  it('fits a 375 px phone: 44 px links and 16 px manifest text', async () => {
    serve(() => json(homeData()));
    mount(<Home />);
    await expectManifest();
    for (const link of screen.getAllByRole('link')) expect(link.className).toMatch(/(^|\s)min-h-11(\s|$)/);
    expect(screen.getByText(MANIFEST[0]!.body).className).toMatch(/(^|\s)text-base(\s|$)/);
  });
});

describe('WelcomeNotice', () => {
  it('keeps the what, AI and data notices and adds the manifest from the rule table', async () => {
    serve(() => json({ code: 'signed-out', message: 'x' }, 401));
    mount(<WelcomeNotice />);
    expect(screen.getByText(aporiaPl.welcome.what)).toBeTruthy();
    expect(screen.getByText(aporiaPl.welcome.ai)).toBeTruthy();
    expect(screen.getByText(aporiaPl.welcome.data)).toBeTruthy();
    await expectManifest();
  });
});
