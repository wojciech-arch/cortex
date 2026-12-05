import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { initI18n, addAppNamespace } from '@cortex/platform-i18n';
import { aporiaPl } from '../../src/web/locales/pl';
import { aporiaEn } from '../../src/web/locales/en';
import { SessionPage } from '../../src/web/pages/SessionPage';
import { Home } from '../../src/web/pages/Home';
import { Start } from '../../src/web/pages/Start';

beforeAll(async () => {
  await initI18n('pl');
  await addAppNamespace('aporia', { pl: async () => aporiaPl, en: async () => aporiaEn }, 'pl');
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const card = { id: 'architekt', group: 'major', number: null, name: 'Architekt', subtitle: 'Konstrukcja', potential: 'P', shadow: 'S', question: 'Q?', move: 'M' };
const detail = (over: Record<string, unknown> = {}, cardOver: Record<string, unknown> = {}) => ({
  id: 's1', status: 'open', locale: 'pl', situation: 'x', createdAt: '', closedAt: null, turnsPerCard: 2,
  spread: { id: 1, slug: 'pojedynczy-wglad', cardCount: 1, name: 'Pojedynczy wgląd', purpose: '', positions: [{ idx: 0, label: 'Perspektywa', meaning: 'm' }] },
  cards: [{ positionIdx: 0, card, insight: null, moveAccepted: false, checkinDueAt: null, checkinNote: null, checkinAt: null, aiTurns: 2,
    messages: [{ role: 'ai', body: 'Hipoteza?', createdAt: '' }, { role: 'user', body: 'Tak', createdAt: '' }, { role: 'ai', body: 'Ostatnie pytanie?', createdAt: '' }], ...cardOver }],
  ...over,
});
const wrap = (path: string, route: string, element: JSX.Element) => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter initialEntries={[path]} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}><Routes><Route path={route} element={element} /></Routes></MemoryRouter>
  </QueryClientProvider>,
);
const mount = () => wrap('/s/s1', '/s/:id', <SessionPage />);
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const respond = (body: unknown) => vi.fn().mockImplementation(async () => json(body));

describe('SessionPage', () => {
  it('disables the message box at the turn cap and asks for the insight', async () => {
    vi.stubGlobal('fetch', respond(detail()));
    mount();
    expect(await screen.findByText(/wyczerpała pytania/)).toBeTruthy();
    expect((screen.getByPlaceholderText('Twoja odpowiedź…') as HTMLTextAreaElement).disabled).toBe(true);
    expect(screen.getByLabelText(/Twój wgląd/)).toBeTruthy();
  });

  it('shows the crisis screen for a crisis session', async () => {
    vi.stubGlobal('fetch', respond(detail({ status: 'crisis' })));
    mount();
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.getByText(/116 123/)).toBeTruthy();
  });

  it('switches to the crisis screen when a reply reports a crisis', async () => {
    let crisis = false;
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async (_url: string, init?: RequestInit) => {
      if (init?.method === 'POST') { crisis = true; return json({ kind: 'crisis' }); }
      return json(crisis ? detail({ status: 'crisis' }) : detail({ turnsPerCard: 6 }, { aiTurns: 1 }));
    }));
    mount();
    const box = await screen.findByPlaceholderText('Twoja odpowiedź…');
    fireEvent.change(box, { target: { value: 'tekst' } });
    fireEvent.click(screen.getByRole('button', { name: 'Wyślij' }));
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.getByText(/116 123/)).toBeTruthy();
  });

  it('shows translated text for a busy send and keeps the typed message', async () => {
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async (_url: string, init?: RequestInit) => (
      init?.method === 'POST' ? json({ code: 'busy', message: 'RAW SERVER TEXT' }, 409) : json(detail({ turnsPerCard: 6 }, { aiTurns: 1 }))
    )));
    mount();
    const box = await screen.findByPlaceholderText('Twoja odpowiedź…');
    fireEvent.change(box, { target: { value: 'moja odpowiedź' } });
    fireEvent.click(screen.getByRole('button', { name: 'Wyślij' }));
    expect(await screen.findByText(aporiaPl.errors.busy)).toBeTruthy();
    expect(screen.queryByText(/RAW SERVER TEXT/)).toBeNull();
    await waitFor(() => expect((screen.getByPlaceholderText('Twoja odpowiedź…') as HTMLTextAreaElement).value).toBe('moja odpowiedź'));
  });
});

const home = (over: Record<string, unknown> = {}) => ({
  spreads: [
    { id: 1, slug: 'pojedynczy-wglad', cardCount: 1, name: 'Pojedynczy wgląd', purpose: 'p1', positions: [] },
    { id: 2, slug: 'trzy-karty', cardCount: 3, name: 'Trzy karty', purpose: 'p3', positions: [] },
  ],
  drawableCount: 2, openSessionId: null, checkins: [], sessionsLeftToday: 3, ...over,
});

describe('Home', () => {
  it('shows an invitation notice, not a raw error, for a signed-in non-member', async () => {
    const fetchMock = vi.fn().mockImplementation(async () => json({ code: 'forbidden', message: 'RAW FORBIDDEN' }, 403));
    vi.stubGlobal('fetch', fetchMock);
    wrap('/', '/', <Home />);
    expect(await screen.findByText(aporiaPl.home.needInvitation)).toBeTruthy();
    expect(screen.queryByText(/RAW FORBIDDEN/)).toBeNull();
    expect(screen.queryByRole('link', { name: aporiaPl.home.start })).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe('Start', () => {
  it('disables a spread that needs more cards than the deck has and shows the live counter', async () => {
    vi.stubGlobal('fetch', respond(home()));
    wrap('/', '/', <Start />);
    const three = (await screen.findByLabelText(/Trzy karty/)) as HTMLInputElement;
    expect(three.disabled).toBe(true);
    expect((screen.getByLabelText(/Pojedynczy wgląd/) as HTMLInputElement).disabled).toBe(false);
    expect(screen.getByText('0 / 2000')).toBeTruthy();
    fireEvent.change(screen.getByLabelText(aporiaPl.start.situationLabel), { target: { value: 'abc' } });
    expect(screen.getByText('3 / 2000')).toBeTruthy();
    expect((screen.getByRole('button', { name: aporiaPl.start.draw }) as HTMLButtonElement).disabled).toBe(true);
  });
});
