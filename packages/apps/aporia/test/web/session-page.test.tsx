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
    <MemoryRouter initialEntries={[path]} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}><Routes><Route path={route} element={element} /><Route path="*" element={<p>elsewhere</p>} /></Routes></MemoryRouter>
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

  const calls = (m: ReturnType<typeof vi.fn>) => m.mock.calls.map((c) => `${(c[1] as RequestInit | undefined)?.method ?? 'GET'} ${String(c[0]).replace('/api/a/aporia', '')}`);
  const insightFlow = (patchStatus: number) => {
    const fetchMock = vi.fn().mockImplementation(async (url: string, init?: RequestInit) => {
      if (init?.method === 'PATCH') return patchStatus === 204 ? new Response(null, { status: 204 }) : json({ code: 'internal', message: 'RAW' }, patchStatus);
      if (init?.method === 'POST' && String(url).endsWith('/close')) return new Response(null, { status: 204 });
      return json(detail({ turnsPerCard: 6 }, { aiTurns: 1 }));
    });
    vi.stubGlobal('fetch', fetchMock);
    return fetchMock;
  };

  it('flushes an unsaved trimmed insight before closing the session', async () => {
    const fetchMock = insightFlow(204);
    mount();
    const input = await screen.findByLabelText(/Twój wgląd/);
    fireEvent.change(input, { target: { value: '  mój wgląd  ' } });
    expect(screen.getByText('9 / 300')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: aporiaPl.dialog.finish }));
    await waitFor(() => expect(calls(fetchMock).some((c) => c.endsWith('/close'))).toBe(true));
    const sent = calls(fetchMock).filter((c) => c.startsWith('PATCH') || c.endsWith('/close'));
    expect(sent).toEqual(['PATCH /sessions/s1/cards/0', 'POST /sessions/s1/close']);
    expect(JSON.parse(String((fetchMock.mock.calls.find((c) => (c[1] as RequestInit | undefined)?.method === 'PATCH')?.[1] as RequestInit).body))).toEqual({ insight: 'mój wgląd' });
  });

  it('does not close and shows the mapped error when the insight cannot be saved', async () => {
    const fetchMock = insightFlow(500);
    mount();
    fireEvent.change(await screen.findByLabelText(/Twój wgląd/), { target: { value: 'wgląd' } });
    fireEvent.click(screen.getByRole('button', { name: aporiaPl.dialog.finish }));
    expect(await screen.findByText(aporiaPl.errors.internal)).toBeTruthy();
    expect(calls(fetchMock).some((c) => c.endsWith('/close'))).toBe(false);
  });

  it('sends null for a whitespace-only insight', async () => {
    const fetchMock = vi.fn().mockImplementation(async (_u: string, init?: RequestInit) => (
      init?.method === 'PATCH' ? new Response(null, { status: 204 }) : json(detail({ turnsPerCard: 6 }, { aiTurns: 1, insight: 'stary' }))
    ));
    vi.stubGlobal('fetch', fetchMock);
    mount();
    const input = await screen.findByLabelText(/Twój wgląd/);
    fireEvent.change(input, { target: { value: '   ' } });
    fireEvent.blur(input);
    await waitFor(() => expect(calls(fetchMock)).toContain('PATCH /sessions/s1/cards/0'));
    const patchCall = fetchMock.mock.calls.find((c) => (c[1] as RequestInit | undefined)?.method === 'PATCH')?.[1] as RequestInit;
    expect(JSON.parse(String(patchCall.body))).toEqual({ insight: null });
  });

  it('does not show one card\'s open error on another card', async () => {
    const second = { positionIdx: 1, card: { ...card, id: 'b', name: 'Bard' }, insight: null, moveAccepted: false, checkinDueAt: null, checkinNote: null, checkinAt: null, aiTurns: 1, messages: [] };
    const two = detail({ turnsPerCard: 6, spread: { id: 2, slug: 'dwie', cardCount: 2, name: 'Dwie', purpose: '', positions: [{ idx: 0, label: 'A', meaning: 'a' }, { idx: 1, label: 'B', meaning: 'b' }] } }, { aiTurns: 0, messages: [] });
    two.cards.push(second as never);
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async (_u: string, init?: RequestInit) => (
      init?.method === 'POST' ? json({ code: 'ai-unavailable', message: 'RAW' }, 502) : json(two)
    )));
    mount();
    fireEvent.click(await screen.findByRole('button', { name: aporiaPl.card.reveal }));
    expect(await screen.findByText(aporiaPl.errors.aiUnavailable)).toBeTruthy();
    expect(screen.getByRole('button', { name: aporiaPl.dialog.retryOpen })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: aporiaPl.dialog.next }));
    await screen.findByText(/Bard/);
    expect(screen.queryByText(aporiaPl.errors.aiUnavailable)).toBeNull();
    expect(screen.queryByRole('button', { name: aporiaPl.dialog.retryOpen })).toBeNull();
  });

  it('offers a retry when the session fails to load', async () => {
    const fetchMock = vi.fn().mockImplementationOnce(async () => json({ code: 'internal', message: 'RAW' }, 500)).mockImplementation(async () => json(detail()));
    vi.stubGlobal('fetch', fetchMock);
    mount();
    expect(await screen.findByText(aporiaPl.errors.internal)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: aporiaPl.home.retry }));
    expect(await screen.findByText(/wyczerpała pytania/)).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledTimes(2);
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

  it('shows the no-sessions-left text and disables submit at the daily limit', async () => {
    vi.stubGlobal('fetch', respond(home({ sessionsLeftToday: 0 })));
    wrap('/', '/', <Start />);
    expect(await screen.findByText(aporiaPl.home.noSessionsLeft)).toBeTruthy();
    fireEvent.change(screen.getByLabelText(aporiaPl.start.situationLabel), { target: { value: 'a'.repeat(30) } });
    expect((screen.getByRole('button', { name: aporiaPl.start.draw }) as HTMLButtonElement).disabled).toBe(true);
  });
});
