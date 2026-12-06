import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { initI18n, addAppNamespace } from '@cortex/platform-i18n';
import { aporiaPl } from '../../src/web/locales/pl';
import { aporiaEn } from '../../src/web/locales/en';
import { Journal } from '../../src/web/pages/Journal';
import { JournalEntry } from '../../src/web/pages/JournalEntry';

beforeAll(async () => {
  await initI18n('pl');
  await addAppNamespace('aporia', { pl: async () => aporiaPl, en: async () => aporiaEn }, 'pl');
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const home = { spreads: [], drawableCount: 9, openSessionId: null, checkins: [], sessionsLeftToday: 5 };
const journal = { items: [
  { id: 's1', createdAt: '2026-12-05T10:00:00Z', status: 'closed', situationExcerpt: 'Praca…', spreadName: 'Pojedynczy wgląd', cards: [{ name: 'Architekt', insight: 'Szukam pewności.' }] },
  { id: 's2', createdAt: '2026-12-04T10:00:00Z', status: 'crisis', situationExcerpt: 'Trudny dzień', spreadName: 'Pojedynczy wgląd', cards: [] },
] };

function json(body: unknown, status = 200) { return new Response(JSON.stringify(body), { status }); }
function Where() { return <p data-testid="where">{useLocation().pathname}</p>; }

function renderJournal(qc = new QueryClient()) {
  return render(<QueryClientProvider client={qc}><MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}><Routes>
    <Route path="/" element={<Journal />} /><Route path="/no-access" element={<Where />} />
  </Routes></MemoryRouter></QueryClientProvider>);
}

describe('Journal', () => {
  it('lists sessions with insights and asks for the phrase before deleting everything', async () => {
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async (input: RequestInfo | URL) => json(String(input).includes('/home') ? home : journal)));
    renderJournal();
    expect(await screen.findByText('Szukam pewności.')).toBeTruthy();
    expect(screen.getByText(/przerwana/)).toBeTruthy();
    expect(screen.getByRole('link', { name: /Pobierz dziennik/ }).getAttribute('href')).toBe('/api/a/aporia/journal/export');
    fireEvent.click(screen.getByRole('button', { name: 'Usuń cały dziennik' }));
    const confirm = screen.getByRole('button', { name: 'Usuń na zawsze' }) as HTMLButtonElement;
    expect(confirm.disabled).toBe(true);
    const field = screen.getByLabelText(/Wpisz swoją frazę/) as HTMLInputElement;
    expect(field.type).toBe('password');
    fireEvent.change(field, { target: { value: 'a b c d e' } });
    expect(confirm.disabled).toBe(false);
  });

  it('deletes everything, clears the platform user and leaves for /no-access', async () => {
    const fetchMock = vi.fn().mockImplementation(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === '/api/me/delete') return new Response(null, { status: 204 });
      return json(url.includes('/home') ? home : journal);
    });
    vi.stubGlobal('fetch', fetchMock);
    const qc = new QueryClient();
    qc.setQueryData(['me'], { id: 'u1' });
    renderJournal(qc);
    await screen.findByText('Szukam pewności.');
    fireEvent.click(screen.getByRole('button', { name: 'Usuń cały dziennik' }));
    fireEvent.change(screen.getByLabelText(/Wpisz swoją frazę/), { target: { value: 'a b c d e' } });
    fireEvent.click(screen.getByRole('button', { name: 'Usuń na zawsze' }));
    expect((await screen.findByTestId('where')).textContent).toBe('/no-access');
    expect(qc.getQueryData(['me'])).toBeNull();
    const call = fetchMock.mock.calls.find((c) => c[0] === '/api/me/delete');
    expect(JSON.parse(String((call?.[1] as RequestInit).body))).toEqual({ phrase: 'a b c d e' });
  });

  it.each([
    [403, 'phrase-mismatch', /fraza nie pasuje/i],
    [503, 'apps-unavailable', /chwilowo wstrzymane/i],
    [500, 'cleanup-failed', /nie zostało dokończone/i],
  ])('maps delete failure %s %s to translated text without echoing the phrase', async (status, code, text) => {
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === '/api/me/delete') return json({ code, message: 'RAW SERVER TEXT' }, status);
      return json(url.includes('/home') ? home : journal);
    }));
    renderJournal();
    await screen.findByText('Szukam pewności.');
    fireEvent.click(screen.getByRole('button', { name: 'Usuń cały dziennik' }));
    fireEvent.change(screen.getByLabelText(/Wpisz swoją frazę/), { target: { value: 'tajna fraza' } });
    fireEvent.click(screen.getByRole('button', { name: 'Usuń na zawsze' }));
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toMatch(text);
    expect(document.body.textContent).not.toContain('RAW SERVER TEXT');
    expect(document.body.textContent).not.toContain('tajna fraza');
  });

  it('has no navigation row of its own', async () => {
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async (input: RequestInfo | URL) => json(String(input).includes('/home') ? home : journal)));
    renderJournal();
    await screen.findByRole('heading', { level: 1 });
    expect(screen.queryByRole('navigation')).toBeNull();
  });

  it('fits a 375 px phone: 44 px targets and 16 px text throughout, confirm form included', async () => {
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async (input: RequestInfo | URL) => json(String(input).includes('/home') ? home : journal)));
    renderJournal();
    await screen.findByText('Szukam pewności.');
    const small = () => document.querySelectorAll('main [class*="text-xs"], main [class*="text-sm"]');
    expect(small()).toHaveLength(0);
    for (const link of screen.getAllByRole('link')) expect(link.className).toMatch(/(^|\s)min-h-11(\s|$)/);
    fireEvent.click(screen.getByRole('button', { name: 'Usuń cały dziennik' }));
    for (const b of screen.getAllByRole('button')) expect(b.className).toMatch(/(^|\s)min-h-11(\s|$)/);
    const field = screen.getByLabelText(/Wpisz swoją frazę/);
    expect(field.className).toMatch(/(^|\s)min-h-11(\s|$)/);
    expect(field.className).toMatch(/(^|\s)text-base(\s|$)/);
    expect(small()).toHaveLength(0);
  });

  it('shows the invitation notice on 403', async () => {
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async () => json({ code: 'forbidden', message: 'x' }, 403)));
    renderJournal();
    expect(await screen.findByText(/potrzebujesz linku z zaproszeniem/)).toBeTruthy();
  });
});

describe('JournalEntry', () => {
  const detail = {
    id: 's1', status: 'closed', locale: 'pl', situation: 'Moja sytuacja', createdAt: '2026-12-05T10:00:00Z', closedAt: null, dialog: [], dialogTurns: 8, dialogTurnsUsed: 0,
    spread: { id: 1, slug: 'single', cardCount: 1, name: 'Pojedynczy wgląd', purpose: 'p', positions: [{ idx: 0, label: 'Sedno', meaning: 'm' }] },
    cards: [{ positionIdx: 0, card: { id: 'c1', group: 'major', number: 1, name: 'Architekt', subtitle: 's', potential: 'pp', shadow: 'sh', question: 'q', move: 'Zrób krok' }, insight: 'Wgląd', moveAccepted: true, rejected: false, revealedAt: '2026-12-05T10:00:00Z', checkinDueAt: null, checkinNote: 'Zrobione', checkinAt: null, aiTurns: 1, messages: [{ role: 'ai', body: 'Pytanie?', createdAt: 'x' }] }],
  };

  it('shows the entry and deletes the session only after confirmation', async () => {
    const fetchMock = vi.fn().mockImplementation(async (_input: RequestInfo | URL, init?: RequestInit) => {
      if (init?.method === 'DELETE') return new Response(null, { status: 204 });
      return json(detail);
    });
    vi.stubGlobal('fetch', fetchMock);
    render(<QueryClientProvider client={new QueryClient()}><MemoryRouter initialEntries={["/aporia/journal/s1"]} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}><Routes>
      <Route path="/aporia/journal/:id" element={<JournalEntry />} /><Route path="/aporia/journal" element={<Where />} />
    </Routes></MemoryRouter></QueryClientProvider>);
    expect(await screen.findByText('Moja sytuacja')).toBeTruthy();
    expect(screen.getByText(/Zrobione/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Usuń tę sesję' }));
    expect(screen.getByText(aporiaPl.journal.deleteSessionConfirm).className).toMatch(/(^|\s)text-base(\s|$)/);
    expect(fetchMock.mock.calls.some((c) => (c[1] as RequestInit | undefined)?.method === 'DELETE')).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Usuń sesję' }));
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/aporia/journal'));
  });
});

describe('JournalEntry — the full record', () => {
  const card = (pos: number, over: Record<string, unknown>) => ({
    positionIdx: pos, card: { id: `c${pos}`, group: 'major', number: null, name: `Karta ${pos + 1}`, subtitle: 's', essence: null, potential: 'p', shadow: 's', question: 'q', move: `Ruch ${pos + 1}`, imagePath: null },
    insight: null, moveAccepted: false, rejected: false, revealedAt: '2026-12-05T10:00:00Z', checkinDueAt: null, checkinNote: null, checkinAt: null, aiTurns: 0, messages: [], atlasInsight: null, ...over,
  });
  const at = '2026-12-05T10:00:00Z';
  const full = {
    id: 's2', status: 'closed', locale: 'pl', situation: 'Decyzja o pracy', createdAt: at, closedAt: at, dialogTurns: 8, dialogTurnsUsed: 3,
    spread: { id: 2, slug: 'trzy', cardCount: 2, name: 'Dwie karty', purpose: 'p', positions: [{ idx: 0, label: 'Sedno', meaning: 'm' }, { idx: 1, label: 'Cień', meaning: 'm' }] },
    cards: [
      card(0, { rejected: true }),
      card(1, { insight: 'Boję się zmiany.', moveAccepted: true }),
    ],
    dialog: [
      { mode: 'self', role: 'ai', body: 'Co **widzisz** w tej karcie?', createdAt: at },
      { mode: 'self', role: 'user', body: 'Lęk przed zmianą.', createdAt: at },
      { mode: 'confront', role: 'ai', body: 'A gdyby to *nie* był lęk?', createdAt: at },
    ],
  };
  const mountEntry = (body: unknown) => {
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async () => json(body)));
    render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter initialEntries={['/aporia/journal/s2']} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}><Routes>
      <Route path="/aporia/journal/:id" element={<JournalEntry />} />
    </Routes></MemoryRouter></QueryClientProvider>);
  };

  it('has no navigation row of its own, and focuses the h1 once loaded', async () => {
    mountEntry(full);
    const h1 = await screen.findByRole('heading', { level: 1, name: 'Dwie karty' });
    expect(h1.nextElementSibling?.textContent).toBe('Sesja zakończona');
    await waitFor(() => expect(document.activeElement).toBe(h1));
    expect(screen.queryByRole('navigation')).toBeNull();
  });

  it('numbers the cards in order when an archived position leaves a gap in idx, and keeps each label', async () => {
    mountEntry({
      ...full,
      spread: { ...full.spread, positions: [{ idx: 0, label: 'Sedno', meaning: 'm' }, { idx: 2, label: 'Trzecie', meaning: 'm' }] },
      cards: [card(0, {}), card(2, {})],
    });
    expect(await screen.findByRole('region', { name: 'Pozycja 1 · Sedno' })).toBeTruthy();
    expect(screen.getByRole('region', { name: 'Pozycja 2 · Trzecie' })).toBeTruthy();
  });

  it('marks a rejected card "nie pasuje" and shows the insight and the accepted move', async () => {
    mountEntry(full);
    const rejected = await screen.findByRole('region', { name: /Sedno/ });
    expect(within(rejected).getByText('nie pasuje')).toBeTruthy();
    const kept = screen.getByRole('region', { name: /Cień/ });
    expect(within(kept).queryByText('nie pasuje')).toBeNull();
    expect(within(kept).getByText(/Boję się zmiany\./)).toBeTruthy();
    expect(within(kept).getByText(/Ruch 2/, { selector: 'p' })).toBeTruthy();
  });

  it('shows the saved Atlas reading under its heading, only on the card that has one', async () => {
    mountEntry({ ...full, cards: [card(0, {}), card(1, { atlasInsight: 'Odczyt Atlasu.\n\n- Wskazówka.' })] });
    const kept = await screen.findByRole('region', { name: /Cień/ });
    expect(within(kept).getByRole('heading', { name: 'Wgląd Atlasu' })).toBeTruthy();
    expect(within(kept).getByText('Odczyt Atlasu.')).toBeTruthy();
    expect(within(screen.getByRole('region', { name: /Sedno/ })).queryByRole('heading', { name: 'Wgląd Atlasu' })).toBeNull();
  });

  it('shows the dialog grouped under each mode label, AI text as plain paragraphs', async () => {
    mountEntry(full);
    const dialog = await screen.findByRole('region', { name: 'DIALOG' });
    const groups = within(dialog).getAllByRole('heading', { level: 3 }).map((h) => h.textContent);
    expect(groups).toEqual(['Samodzielna refleksja', 'Konfrontacja']);
    expect(within(dialog).getByText('Co widzisz w tej karcie?')).toBeTruthy();
    expect(within(dialog).getByText('A gdyby to nie był lęk?')).toBeTruthy();
    expect(within(dialog).getByText('Lęk przed zmianą.')).toBeTruthy();
    expect(dialog.textContent).not.toMatch(/[*]/);
  });

  it('shows the per-card messages of an old session read-only, and no dialog section', async () => {
    mountEntry({ ...full, dialog: [], cards: [card(0, { messages: [{ role: 'ai', body: '**Stare** pytanie?', createdAt: at }, { role: 'user', body: 'Stara odpowiedź', createdAt: at }] }), card(1, {})] });
    expect(await screen.findByText('Stare pytanie?')).toBeTruthy();
    expect(screen.getByText('Stara odpowiedź')).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'DIALOG' })).toBeNull();
    expect(screen.queryByRole('textbox')).toBeNull();
  });
});
