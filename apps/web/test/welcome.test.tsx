import { StrictMode, useState } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Link, MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { initI18n } from '@cortex/platform-i18n';
import { ChromeThemeContext, useChromeTheme, type AppWeb, type HeaderApp } from '@cortex/platform-ui';
import { Restore } from '../src/pages/Restore';
import { Welcome } from '../src/pages/Welcome';

beforeAll(async () => { await initI18n('pl'); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const memoryStorage = () => {
  const data = new Map<string, string>();
  return { data, getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v), removeItem: (k: string) => void data.delete(k) };
};

function Where() {
  const l = useLocation();
  return <p data-testid="where">{l.pathname}{l.search}{l.hash}</p>;
}

const future = { v7_startTransition: true, v7_relativeSplatPath: true } as const;
function renderWelcome(entry = '/demo/welcome#t=tok12345', me: { isAnonymous: boolean } | null = null, apps: Readonly<Record<string, () => Promise<{ default: AppWeb }>>> = {}) {
  const qc = new QueryClient();
  qc.setQueryData(['me'], me);
  return render(
    <StrictMode>
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={[entry]} future={future}>
          <Routes>
            <Route path="/:slug/welcome" element={<><Welcome apps={apps} /><Where /></>} />
            <Route path="/:slug" element={<Where />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    </StrictMode>,
  );
}
const phraseResponse = () => new Response(JSON.stringify({ phrase: 'alfa-beta-gamma-delta-omega', app: 'demo' }), { status: 200 });

describe('Welcome', () => {
  it('asks before unloading while the phrase is unconfirmed and stops after confirming', async () => {
    const add = vi.spyOn(window, 'addEventListener');
    const remove = vi.spyOn(window, 'removeEventListener');
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async () => phraseResponse()));
    renderWelcome();
    await screen.findByText('alfa · beta · gamma · delta · omega');
    const guard = add.mock.calls.filter(([type]) => type === 'beforeunload').at(-1)?.[1] as EventListener;
    expect(guard).toBeTypeOf('function');
    const ev = new Event('beforeunload', { cancelable: true });
    guard(ev);
    expect(ev.defaultPrevented).toBe(true);
    fireEvent.change(screen.getByLabelText(/Wpisz ostatnie słowo/), { target: { value: 'omega' } });
    fireEvent.click(screen.getByRole('button', { name: /Zapisałem/ }));
    await waitFor(() => expect(remove.mock.calls.some(([type, fn]) => type === 'beforeunload' && fn === guard)).toBe(true));
  });

  it('says right above the confirm button that dialog messages go to the AI provider and the journal does not', async () => {
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async () => phraseResponse()));
    renderWelcome();
    const button = await screen.findByRole('button', { name: /Zapisałem/ });
    const line = button.previousElementSibling;
    expect(line?.textContent).toBe('Twoje wiadomości w dialogu trafiają do dostawcy AI; dziennik nie.');
    expect(line?.className.split(' ')).toContain('text-base');
  });

  it('accepts the last word typed without diacritics', async () => {
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async () => new Response(JSON.stringify({ phrase: 'alfa-beta-gamma-delta-źdźbło', app: 'demo' }), { status: 200 })));
    renderWelcome();
    await screen.findByText('alfa · beta · gamma · delta · źdźbło');
    fireEvent.change(screen.getByLabelText(/Wpisz ostatnie słowo/), { target: { value: ' ZDZBLO ' } });
    fireEvent.click(screen.getByRole('button', { name: /Zapisałem/ }));
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/demo'));
  });

  it('still rejects a wrong last word', async () => {
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async () => new Response(JSON.stringify({ phrase: 'alfa-beta-gamma-delta-łódź', app: 'demo' }), { status: 200 })));
    renderWelcome();
    await screen.findByText('alfa · beta · gamma · delta · łódź');
    fireEvent.change(screen.getByLabelText(/Wpisz ostatnie słowo/), { target: { value: 'lodzie' } });
    fireEvent.click(screen.getByRole('button', { name: /Zapisałem/ }));
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.getByTestId('where').textContent).toBe('/demo/welcome');
  });

  it('joins exactly once under StrictMode, strips the token from the URL, and keeps the phrase out of storage and console', async () => {
    const local = memoryStorage();
    const session = memoryStorage();
    vi.stubGlobal('localStorage', local);
    vi.stubGlobal('sessionStorage', session);
    const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((m) => vi.spyOn(console, m));
    const fetchMock = vi.fn().mockImplementation(async () => phraseResponse());
    vi.stubGlobal('fetch', fetchMock);
    renderWelcome();
    expect(await screen.findByText('alfa · beta · gamma · delta · omega')).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('where').textContent).toBe('/demo/welcome');
    expect(JSON.stringify([...local.data])).not.toContain('omega');
    expect(JSON.stringify([...session.data])).not.toContain('omega');
    for (const spy of spies) expect(spy).not.toHaveBeenCalled();
  });

  it('reads the token from the URL fragment and posts it', async () => {
    const fetchMock = vi.fn().mockImplementation(async () => phraseResponse());
    vi.stubGlobal('fetch', fetchMock);
    renderWelcome('/demo/welcome#t=frag12345');
    await screen.findByText('alfa · beta · gamma · delta · omega');
    expect(JSON.parse(String((fetchMock.mock.calls[0] as [unknown, RequestInit])[1].body))).toMatchObject({ token: 'frag12345' });
    expect(screen.getByTestId('where').textContent).toBe('/demo/welcome');
  });

  it('still accepts an older ?t= link and strips it from the URL', async () => {
    const fetchMock = vi.fn().mockImplementation(async () => phraseResponse());
    vi.stubGlobal('fetch', fetchMock);
    renderWelcome('/demo/welcome?t=query12345');
    await screen.findByText('alfa · beta · gamma · delta · omega');
    expect(JSON.parse(String((fetchMock.mock.calls[0] as [unknown, RequestInit])[1].body))).toMatchObject({ token: 'query12345' });
    expect(screen.getByTestId('where').textContent).toBe('/demo/welcome');
  });

  it('never posts when the page opens without a token, and shows the invalid-link text', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    renderWelcome('/demo/welcome');
    expect(await screen.findByText(/nie jest prawidłowy/)).toBeTruthy();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('sends an anonymous visitor without a token to the app instead of re-joining', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    renderWelcome('/demo/welcome', { isAnonymous: true });
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/demo'));
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('treats an already-joined answer as "go to the app"', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ code: 'already-joined', message: 'SERVER TEXT' }), { status: 409 })));
    renderWelcome();
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/demo'));
  });

  const optedIn = { demo: async () => ({ default: { routes: [], adminRoutes: [], locales: { pl: async () => ({}), en: async () => ({}) }, acceptsJoinToken: true } satisfies AppWeb }) };
  const alreadyJoined = () => new Response(JSON.stringify({ code: 'already-joined', message: 'x' }), { status: 409 });

  it('hands the token to an app that accepts it after the phrase is confirmed', async () => {
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async () => phraseResponse()));
    renderWelcome('/demo/welcome#t=tok12345', null, optedIn);
    fireEvent.change(await screen.findByLabelText(/Wpisz ostatnie słowo/), { target: { value: 'omega' } });
    fireEvent.click(screen.getByRole('button', { name: /Zapisałem/ }));
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/demo#t=tok12345'));
  });

  it('hands the token over when the user already joined the app', async () => {
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async () => alreadyJoined()));
    renderWelcome('/demo/welcome#t=tok12345', { isAnonymous: true }, optedIn);
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/demo#t=tok12345'));
  });

  it('warns without the token when the app module fails to load, and still opens the app', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async () => alreadyJoined()));
    renderWelcome('/demo/welcome#t=tok12345', { isAnonymous: true }, { demo: async () => { throw new Error('chunk failed'); } });
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/demo'));
    expect(warn.mock.calls.some((c) => String(c[0]).includes('"event":"app-module-load-failed","slug":"demo"'))).toBe(true);
    expect(JSON.stringify(warn.mock.calls)).not.toContain('tok12345');
  });

  it('never puts the token in the URL for apps that did not opt in', async () => {
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async () => alreadyJoined()));
    renderWelcome('/demo/welcome#t=tok12345', { isAnonymous: true });
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/demo'));
  });
});

describe('Welcome broken links', () => {
  const failWith = (code: string) => vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ code, message: 'SERVER TEXT' }), { status: 400 })));

  it.each([
    ['link-expired', /wygasł/],
    ['link-revoked', /unieważniony/],
    ['link-exhausted', /wykorzystany/],
    ['link-invalid', /nie jest prawidłowy/],
  ])('explains %s with its own text', async (code, text) => {
    failWith(code);
    renderWelcome();
    expect(await screen.findByText(text)).toBeTruthy();
    expect(screen.queryByText(/SERVER TEXT/)).toBeNull();
  });

  it('titles the error state with the app name, not the journal', async () => {
    failWith('link-expired');
    renderWelcome('/aporia/welcome#t=tok12345');
    await screen.findByRole('alert');
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Aporia');
  });

  // On a 375 px phone the app notice (with its manifest) fills several screens, so the phrase and link errors come first.
  describe('with an app notice', () => {
    const withNotice = { demo: async () => ({ default: { routes: [], adminRoutes: [], locales: { pl: async () => ({}), en: async () => ({}) }, welcomeNotice: () => <p>Długa nota aplikacji</p> } }) };
    const precedes = (a: Element, b: Element) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;

    it('shows the phrase form before the notice', async () => {
      vi.stubGlobal('fetch', vi.fn().mockImplementation(async () => phraseResponse()));
      renderWelcome('/demo/welcome#t=tok12345', null, withNotice);
      const phrase = await screen.findByText('alfa · beta · gamma · delta · omega');
      expect(precedes(phrase, await screen.findByText('Długa nota aplikacji'))).toBe(true);
    });
    it('shows a broken-link error before the notice', async () => {
      failWith('link-revoked');
      renderWelcome('/demo/welcome#t=tok12345', null, withNotice);
      const alert = await screen.findByRole('alert');
      expect(precedes(alert, await screen.findByText('Długa nota aplikacji'))).toBe(true);
    });
  });

  it('redeems a second link pasted while the page is open', async () => {
    const fetchMock = vi.fn().mockImplementation(async () => phraseResponse());
    vi.stubGlobal('fetch', fetchMock);
    renderWelcome('/demo/welcome#t=first1234');
    await screen.findByText('alfa · beta · gamma · delta · omega');
    window.history.pushState(null, '', '/demo/welcome#t=second1234');
    window.dispatchEvent(new HashChangeEvent('hashchange'));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    expect(JSON.parse(String((fetchMock.mock.calls[1] as [unknown, RequestInit])[1].body))).toMatchObject({ token: 'second1234' });
  });
});

describe('app chrome on the join and restore pages', () => {
  const themedApp: AppWeb = {
    routes: [], adminRoutes: [], locales: { pl: async () => ({}), en: async () => ({}) },
    themeClass: 'demo-theme', brand: 'DEMO', HeaderActions: () => <p>demo actions</p>,
  };
  const themed = { demo: async () => ({ default: themedApp }) };
  function Probe() {
    const { themeClass, headerApp: h } = useChromeTheme();
    return <p data-testid="chrome">{themeClass ?? 'none'} {h ? `${h.slug} ${h.brand ?? ''} ${String(h.isAdmin)} ${h.Actions ? 'actions' : 'no-actions'}` : 'no-header'}</p>;
  }
  function Shell({ page, entry }: { page: JSX.Element; entry: string }) {
    const [themeClass, setThemeClass] = useState<string | null>(null);
    const [headerApp, setHeaderApp] = useState<HeaderApp | null>(null);
    return (
      <ChromeThemeContext.Provider value={{ themeClass, setThemeClass, headerApp, setHeaderApp }}>
        <MemoryRouter initialEntries={[entry]} future={future}>
          <Routes>
            <Route path="/:slug/welcome" element={page} />
            <Route path="/:slug/restore" element={page} />
            <Route path="/away" element={<p>away</p>} />
          </Routes>
          <Link to="/away">leave</Link>
          <Probe />
        </MemoryRouter>
      </ChromeThemeContext.Provider>
    );
  }

  it.each([
    ['welcome', <Welcome key="w" apps={themed} />],
    ['restore', <Restore key="r" apps={themed} />],
  ] as const)('/demo/%s takes the app theme and brand without header actions, and clears both on leaving', async (name, page) => {
    vi.stubGlobal('fetch', vi.fn());
    render(<QueryClientProvider client={new QueryClient()}><Shell page={page} entry={`/demo/${name}`} /></QueryClientProvider>);
    await waitFor(() => expect(screen.getByTestId('chrome').textContent).toBe('demo-theme demo DEMO false no-actions'));
    fireEvent.click(screen.getByText('leave'));
    await screen.findByText('away');
    expect(screen.getByTestId('chrome').textContent).toBe('none no-header');
  });

  it('stays neutral for an unknown app', async () => {
    vi.stubGlobal('fetch', vi.fn());
    render(<QueryClientProvider client={new QueryClient()}><Shell page={<Restore apps={themed} />} entry="/other/restore" /></QueryClientProvider>);
    await screen.findByRole('button', { name: 'Otwórz dziennik' });
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.getByTestId('chrome').textContent).toBe('none no-header');
  });
});
