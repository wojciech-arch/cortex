import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { initI18n, addAppNamespace } from '@cortex/platform-i18n';
import { aporiaPl } from '../../src/web/locales/pl';
import { aporiaEn } from '../../src/web/locales/en';
import type { CardView } from '../../src/web/api';
import { SessionPage } from '../../src/web/pages/SessionPage';
import { Home } from '../../src/web/pages/Home';
import { Start } from '../../src/web/pages/Start';

beforeAll(async () => {
  await initI18n('pl');
  await addAppNamespace('aporia', { pl: async () => aporiaPl, en: async () => aporiaEn }, 'pl');
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const card: CardView = { id: 'architekt', group: 'major', number: null, name: 'Architekt', subtitle: 'Konstrukcja', essence: null, potential: 'P', shadow: 'S', question: 'Q?', move: 'M', imagePath: null };
const REVEALED = '2026-12-05T10:00:00.000Z';
const SITUATION = 'Od miesięcy wracam do tej samej decyzji o pracy.';
const MODE_LABELS = ['Samodzielna refleksja', 'Analiza rozkładu', 'Konfrontacja', 'Odniesienie do sytuacji'];
const MODE_TEXTS = [
  'Pytania pomagające samodzielnie odczytać karty.',
  'Możliwe związki i napięcia pomiędzy kartami.',
  'Krytyczne spojrzenie na moją własną interpretację.',
  'Wspólna analiza kart w kontekście mojego doświadczenia.',
];
const INTRO = 'Nie musimy znaleźć jednej odpowiedzi. Możemy przyjrzeć się temu, jakie pytania otwiera Twój rozkład.';

interface Msg { role: 'user' | 'ai'; body: string; createdAt: string }
interface DialogRow extends Msg { mode: 'self' | 'spread' | 'confront' | 'situation' }
const sessionCard = (pos: number, over: Record<string, unknown> = {}) => ({
  positionIdx: pos, card: { ...card, id: `c${pos}`, name: `Karta ${pos + 1}` }, insight: null as string | null, moveAccepted: false, rejected: false,
  revealedAt: REVEALED as string | null, checkinDueAt: null, checkinNote: null, checkinAt: null, aiTurns: 0, messages: [] as Msg[], atlasInsight: null as string | null, ...over,
});
const spreadOf = (n: number) => ({
  id: n, slug: `s${n}`, cardCount: n, name: n === 1 ? 'Pojedynczy wgląd' : 'Trzy karty', purpose: '',
  positions: Array.from({ length: n }, (_, i) => ({ idx: i, label: `Pozycja-${i + 1}`, meaning: `Znaczenie ${i + 1}` })),
});
const detail = (n = 1, over: Record<string, unknown> = {}, cardOver: Record<string, unknown> = {}) => ({
  id: 's1', status: 'open', locale: 'pl', situation: SITUATION, createdAt: '', closedAt: null,
  dialog: [] as DialogRow[], dialogTurns: 8, dialogTurnsUsed: 0, spread: spreadOf(n),
  cards: Array.from({ length: n }, (_, i) => sessionCard(i, cardOver)),
  ...over,
});
type Detail = ReturnType<typeof detail>;

const wrap = (path: string, route: string, element: JSX.Element) => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter initialEntries={[path]} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}><Routes><Route path={route} element={element} /><Route path="*" element={<p>elsewhere</p>} /></Routes></MemoryRouter>
  </QueryClientProvider>,
);
const mount = () => wrap('/s/s1', '/s/:id', <SessionPage />);
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const noContent = () => new Response(null, { status: 204 });
const respond = (body: unknown) => vi.fn().mockImplementation(async () => json(body));
type FetchMock = ReturnType<typeof vi.fn>;
const calls = (m: FetchMock) => m.mock.calls.map((c) => `${(c[1] as RequestInit | undefined)?.method ?? 'GET'} ${String(c[0]).replace('/api/a/aporia', '')}`);
const bodies = (m: FetchMock, suffix: string) => m.mock.calls
  .filter((c) => String(c[0]).endsWith(suffix) && (c[1] as RequestInit | undefined)?.method !== undefined)
  .map((c) => JSON.parse(String((c[1] as RequestInit).body)) as unknown);

type AtlasHandler = (pos: number, state: Detail) => Response | Promise<Response>;

type DialogHandler = (body: { mode: DialogRow['mode']; text?: string }, state: Detail) => Response;
const aiReply = (text: string): DialogHandler => (body, state) => {
  if (body.text !== undefined) state.dialog.push({ mode: body.mode, role: 'user', body: body.text, createdAt: REVEALED });
  state.dialog.push({ mode: body.mode, role: 'ai', body: text, createdAt: REVEALED });
  state.dialogTurnsUsed += 1;
  return json({ kind: 'reply', text, turnsUsed: state.dialogTurnsUsed });
};

/** A stateful stand-in for the session API: reveal and PATCH change what the next GET returns. */
function fakeServer(initial: Detail, opts: { atlas?: AtlasHandler; dialog?: DialogHandler; patchStatus?: number; revealStatus?: number } = {}) {
  const state: Detail = structuredClone(initial);
  const fetchMock = vi.fn().mockImplementation(async (url: string, init?: RequestInit) => {
    const path = String(url).replace('/api/a/aporia', '');
    const method = init?.method ?? 'GET';
    const body: unknown = init?.body ? JSON.parse(String(init.body)) : undefined;
    if (method === 'GET') return json(state);
    const reveal = /\/cards\/(\d+)\/reveal$/.exec(path);
    if (reveal) {
      if (opts.revealStatus) return json({ code: 'internal', message: 'RAW' }, opts.revealStatus);
      const c = state.cards[Number(reveal[1])];
      if (c) c.revealedAt = REVEALED;
      return noContent();
    }
    const patch = /\/cards\/(\d+)$/.exec(path);
    if (method === 'PATCH' && patch) {
      if (opts.patchStatus) return json({ code: 'internal', message: 'RAW' }, opts.patchStatus);
      Object.assign(state.cards[Number(patch[1])] ?? {}, body);
      return noContent();
    }
    const atlas = /\/cards\/(\d+)\/atlas-insight$/.exec(path);
    if (atlas) return await (opts.atlas ?? (() => json({ code: 'not-found', message: 'RAW' }, 404)))(Number(atlas[1]), state);
    if (path.endsWith('/dialog')) return (opts.dialog ?? aiReply('Co widzisz?'))(body as Parameters<DialogHandler>[0], state);
    if (path.endsWith('/close')) { state.status = 'closed'; return noContent(); }
    return json({ code: 'not-found', message: 'RAW' }, 404);
  });
  vi.stubGlobal('fetch', fetchMock);
  return { fetchMock, state };
}

const phoneList = () => within(document.querySelector('ol.md\\:hidden') as HTMLElement);
const openPanel = async () => fireEvent.click(await screen.findByRole('button', { name: 'Otwórz dialog' }));
const textbox = () => screen.getByRole('textbox', { name: 'Twoja odpowiedź…' }) as HTMLTextAreaElement;

describe('SessionPage — page and cards', () => {
  it('shows the spread name, the situation as a quote, and has no navigation row of its own', async () => {
    fakeServer(detail(1));
    mount();
    expect(await screen.findByRole('heading', { level: 1, name: 'Pojedynczy wgląd' })).toBeTruthy();
    expect(screen.getByText(SITUATION).closest('blockquote')).not.toBeNull();
    expect(screen.queryByRole('navigation')).toBeNull();
  });

  it('moves focus to the h1 once the session loads', async () => {
    fakeServer(detail(1));
    mount();
    const h1 = await screen.findByRole('heading', { level: 1 });
    await waitFor(() => expect(document.activeElement).toBe(h1));
  });

  it('stacks every position with its label and meaning, face down, without a next-card stepper', async () => {
    fakeServer(detail(3, {}, { revealedAt: null }));
    mount();
    await screen.findByRole('heading', { level: 1 });
    const backs = phoneList().getAllByRole('button', { name: aporiaPl.card.reveal });
    expect(backs).toHaveLength(3);
    expect(backs.every((back) => back.classList.contains('max-w-36'))).toBe(true);
    for (const n of [1, 2, 3]) {
      expect(phoneList().getByText(new RegExp(`Pozycja-${n}`))).toBeTruthy();
      expect(phoneList().getByText(`Znaczenie ${n}`)).toBeTruthy();
    }
    expect(screen.queryByRole('button', { name: /Następna karta/ })).toBeNull();
  });

  it('keeps the original card back for a one-card spread', async () => {
    fakeServer(detail(1, {}, { revealedAt: null }));
    mount();
    const back = await screen.findByRole('button', { name: aporiaPl.card.reveal });
    expect(back.classList.contains('max-w-xs')).toBe(true);
    expect(back.classList.contains('max-w-36')).toBe(false);
  });

  it('numbers the cards in order when an archived position leaves a gap in idx, and reveals by idx', async () => {
    const gap = detail(2, {}, { revealedAt: null });
    gap.spread.positions = [{ idx: 0, label: 'Pozycja-1', meaning: 'm' }, { idx: 2, label: 'Pozycja-3', meaning: 'm' }];
    gap.cards = [sessionCard(0, { revealedAt: null }), sessionCard(2, { revealedAt: null })];
    const { fetchMock } = fakeServer(gap);
    mount();
    await screen.findByRole('heading', { level: 1 });
    expect(phoneList().getByRole('heading', { name: 'Pozycja 1 · Pozycja-1' })).toBeTruthy();
    expect(phoneList().getByRole('heading', { name: 'Pozycja 2 · Pozycja-3' })).toBeTruthy();
    fireEvent.click(phoneList().getAllByRole('button', { name: aporiaPl.card.reveal })[1] as HTMLElement);
    await waitFor(() => expect(calls(fetchMock)).toContain('POST /sessions/s1/cards/2/reveal'));
  });

  it('reveals a card through the reveal endpoint and never calls the dialog on its own', async () => {
    const { fetchMock } = fakeServer(detail(2, {}, { revealedAt: null }));
    mount();
    await screen.findByRole('heading', { level: 1 });
    fireEvent.click(phoneList().getAllByRole('button', { name: aporiaPl.card.reveal })[0] as HTMLElement);
    await waitFor(() => expect(calls(fetchMock)).toContain('POST /sessions/s1/cards/0/reveal'));
    expect(await phoneList().findByRole('heading', { name: /Karta 1/ })).toBeTruthy();
    expect(calls(fetchMock).filter((c) => c.startsWith('POST'))).toEqual(['POST /sessions/s1/cards/0/reveal']);
  });

  it('turns a card back face down and shows the error on that card only when the reveal fails', async () => {
    fakeServer(detail(2, {}, { revealedAt: null }), { revealStatus: 500 });
    mount();
    await screen.findByRole('heading', { level: 1 });
    fireEvent.click(phoneList().getAllByRole('button', { name: aporiaPl.card.reveal })[0] as HTMLElement);
    const alert = await phoneList().findByText(aporiaPl.errors.internal);
    expect(phoneList().getAllByText(aporiaPl.errors.internal)).toHaveLength(1);
    expect(alert.closest('li')?.textContent).toContain('Pozycja-1');
    expect(phoneList().getAllByRole('button', { name: aporiaPl.card.reveal })).toHaveLength(2);
  });

  it('toggles "Nie pasuje" with aria-pressed and PATCHes rejected', async () => {
    const { fetchMock } = fakeServer(detail(1));
    mount();
    const toggle = await screen.findByRole('button', { name: 'Nie pasuje' });
    expect(toggle.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(toggle);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Nie pasuje' }).getAttribute('aria-pressed')).toBe('true'));
    expect(bodies(fetchMock, '/cards/0')).toEqual([{ rejected: true }]);
  });

  it('offers the move only for a card that has one', async () => {
    const axiom: CardView = { ...card, group: 'axiom', potential: null, shadow: null, move: null };
    const s = detail(2);
    s.cards[1] = { ...s.cards[1]!, card: { ...axiom, id: 'ax', name: 'CZAS' } };
    fakeServer(s);
    mount();
    await screen.findByRole('heading', { level: 1 });
    expect(phoneList().getAllByLabelText(/Twój wgląd/)).toHaveLength(2);
    expect(phoneList().getAllByText(new RegExp(aporiaPl.dialog.acceptMove))).toHaveLength(1);
  });

  it('flushes every unsaved trimmed insight before closing the session', async () => {
    const { fetchMock } = fakeServer(detail(2));
    mount();
    await screen.findByRole('heading', { level: 1 });
    const [a, b] = phoneList().getAllByLabelText(/Twój wgląd/);
    fireEvent.change(a as HTMLElement, { target: { value: '  mój wgląd  ' } });
    fireEvent.change(b as HTMLElement, { target: { value: 'drugi' } });
    expect(phoneList().getByText('9 / 300')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: aporiaPl.dialog.finish }));
    await waitFor(() => expect(calls(fetchMock).some((c) => c.endsWith('/close'))).toBe(true));
    expect(calls(fetchMock).filter((c) => !c.startsWith('GET'))).toEqual(['PATCH /sessions/s1/cards/0', 'PATCH /sessions/s1/cards/1', 'POST /sessions/s1/close']);
    expect(bodies(fetchMock, '/cards/0')).toEqual([{ insight: 'mój wgląd' }]);
  });

  it('does not close and shows the mapped error when an insight cannot be saved', async () => {
    const { fetchMock } = fakeServer(detail(1), { patchStatus: 500 });
    mount();
    fireEvent.change(await screen.findByLabelText(/Twój wgląd/), { target: { value: 'wgląd' } });
    fireEvent.click(screen.getByRole('button', { name: aporiaPl.dialog.finish }));
    expect(await screen.findByText(aporiaPl.errors.internal)).toBeTruthy();
    expect(calls(fetchMock).some((c) => c.endsWith('/close'))).toBe(false);
  });

  it('sends null for a whitespace-only insight', async () => {
    const { fetchMock } = fakeServer(detail(1, {}, { insight: 'stary' }));
    mount();
    const input = await screen.findByLabelText(/Twój wgląd/);
    fireEvent.change(input, { target: { value: '   ' } });
    fireEvent.blur(input);
    await waitFor(() => expect(calls(fetchMock)).toContain('PATCH /sessions/s1/cards/0'));
    expect(bodies(fetchMock, '/cards/0')).toEqual([{ insight: null }]);
  });

  it('shows the crisis screen for a crisis session', async () => {
    vi.stubGlobal('fetch', respond(detail(1, { status: 'crisis' })));
    mount();
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.getByText(/116 123/)).toBeTruthy();
  });

  it('offers a retry when the session fails to load', async () => {
    const fetchMock = vi.fn().mockImplementationOnce(async () => json({ code: 'internal', message: 'RAW' }, 500)).mockImplementation(async () => json(detail(1)));
    vi.stubGlobal('fetch', fetchMock);
    mount();
    expect(await screen.findByText(aporiaPl.errors.internal)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: aporiaPl.home.retry }));
    expect(await screen.findByLabelText(/Twój wgląd/)).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('shows a legacy per-card reading read-only and no dialog panel', async () => {
    const legacy = { aiTurns: 2, messages: [{ role: 'ai', body: 'Hipoteza?', createdAt: '' }, { role: 'user', body: 'Tak', createdAt: '' }, { role: 'ai', body: '**Ostatnie** pytanie?', createdAt: '' }] };
    fakeServer(detail(1, {}, legacy));
    mount();
    expect(await screen.findByText('Ostatnie pytanie?')).toBeTruthy();
    expect(screen.getByText('Tak')).toBeTruthy();
    expect(screen.queryByText('DIALOG')).toBeNull();
    expect(screen.queryByRole('textbox', { name: 'Twoja odpowiedź…' })).toBeNull();
  });

  it('shows saved details in a closed legacy session and leaves undrawn content face down', async () => {
    const { fetchMock } = fakeServer(detail(2, {
      status: 'closed',
      cards: [
        sessionCard(0, {
          revealedAt: null,
          messages: [{ role: 'ai', body: 'Zapisane pytanie', createdAt: REVEALED }],
          insight: 'Zapisany wgląd',
          rejected: true,
          moveAccepted: true,
          checkinNote: 'Zapisana notatka',
        }),
        sessionCard(1, { revealedAt: null }),
      ],
    }));
    mount();
    expect(await screen.findByText('Sesja zakończona')).toBeTruthy();
    expect(phoneList().getByText('Zapisane pytanie')).toBeTruthy();
    expect(phoneList().getByText('Zapisany wgląd')).toBeTruthy();
    expect(phoneList().getByText('Nie pasuje')).toBeTruthy();
    expect(phoneList().getByText(/Zapisana notatka/)).toBeTruthy();
    expect(phoneList().getByText('Karta nieodkryta')).toBeTruthy();
    expect(screen.queryAllByRole('textbox')).toHaveLength(0);
    expect(screen.queryAllByRole('checkbox')).toHaveLength(0);
    expect(screen.queryByRole('button', { name: aporiaPl.card.reveal })).toBeNull();
    expect(screen.queryByRole('button', { name: aporiaPl.dialog.finish })).toBeNull();
    expect(calls(fetchMock)).toEqual(['GET /sessions/s1']);
  });
});

describe('SessionPage — DIALOG panel', () => {
  it('stays absent until every card is revealed, then opens on request without calling the AI', async () => {
    const { fetchMock } = fakeServer(detail(2, {}, { revealedAt: null }));
    mount();
    await screen.findByRole('heading', { level: 1 });
    const reveal = () => fireEvent.click(phoneList().getAllByRole('button', { name: aporiaPl.card.reveal })[0] as HTMLElement);
    reveal();
    await phoneList().findByRole('heading', { name: /Karta 1/ });
    expect(screen.queryByText('DIALOG')).toBeNull();
    reveal();
    expect(await screen.findByRole('heading', { level: 2, name: 'DIALOG' })).toBeTruthy();
    expect(screen.getByText('APORIA / PARTNER REFLEKSJI')).toBeTruthy();
    const header = screen.getByRole('region', { name: 'DIALOG' }).querySelector('header') as HTMLElement;
    expect(header.querySelector('img')).toBeNull();
    const vesica = header.querySelector('svg') as SVGElement;
    expect(vesica.getAttribute('aria-hidden')).toBe('true');
    expect(vesica.querySelectorAll('circle').length).toBeGreaterThanOrEqual(2);
    expect(screen.queryByText(MODE_LABELS[0] as string)).toBeNull();
    await openPanel();
    expect(screen.getByText(INTRO)).toBeTruthy();
    MODE_LABELS.forEach((label, i) => {
      const row = screen.getByRole('button', { name: new RegExp(label) });
      expect(row.textContent).toContain(MODE_TEXTS[i]);
      expect(row.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
    });
    expect(calls(fetchMock).some((c) => c.endsWith('/dialog'))).toBe(false);
  });

  it('hides "Analiza rozkładu" for a one-card spread', async () => {
    fakeServer(detail(1));
    mount();
    await openPanel();
    for (const label of ['Samodzielna refleksja', 'Konfrontacja', 'Odniesienie do sytuacji']) expect(screen.getByRole('button', { name: new RegExp(label) })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Analiza rozkładu/ })).toBeNull();
  });

  it('posts the chosen mode, renders the reply as plain text and marks the active mode chip inert', async () => {
    const { fetchMock } = fakeServer(detail(3), { dialog: aiReply('**Ruch:** zrób *już* to') });
    mount();
    await openPanel();
    fireEvent.click(screen.getByRole('button', { name: /Konfrontacja/ }));
    expect(await screen.findByText('Ruch: zrób już to')).toBeTruthy();
    expect(bodies(fetchMock, '/dialog')).toEqual([{ mode: 'confront' }]);
    expect(document.body.textContent).not.toContain('*');
    const active = screen.getByRole('button', { name: 'Konfrontacja', pressed: true }) as HTMLButtonElement;
    expect(active.disabled).toBe(true);
    expect(screen.getByRole('button', { name: 'Samodzielna refleksja', pressed: false })).toBeTruthy();
  });

  it('sends typed text in the current mode, switches mode with a chip and draws a divider at the switch', async () => {
    const { fetchMock } = fakeServer(detail(3, { dialog: [{ mode: 'self', role: 'ai', body: 'Pierwsze pytanie?', createdAt: REVEALED }], dialogTurnsUsed: 1 }));
    mount();
    expect(await screen.findByText('Pierwsze pytanie?')).toBeTruthy();
    fireEvent.change(textbox(), { target: { value: 'Moja odpowiedź' } });
    fireEvent.click(screen.getByRole('button', { name: aporiaPl.dialog.send }));
    await waitFor(() => expect(textbox().value).toBe(''));
    fireEvent.click(screen.getByRole('button', { name: 'Analiza rozkładu', pressed: false }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Analiza rozkładu', pressed: true })).toBeTruthy());
    expect(bodies(fetchMock, '/dialog')).toEqual([{ mode: 'self', text: 'Moja odpowiedź' }, { mode: 'spread' }]);
    expect(screen.getByText('Moja odpowiedź')).toBeTruthy();
    expect(screen.getByText(/Tryb: Analiza rozkładu/)).toBeTruthy();
    expect(screen.getByText('Odpowiedzi przewodnika: 3 z 8')).toBeTruthy();
  });

  it('closes into the crisis screen when the reply is a crisis', async () => {
    fakeServer(detail(1), { dialog: (_b, state) => { state.status = 'crisis'; return json({ kind: 'crisis' }); } });
    mount();
    await openPanel();
    fireEvent.click(screen.getByRole('button', { name: /Samodzielna refleksja/ }));
    expect(await screen.findByText(/116 123/)).toBeTruthy();
    expect(screen.getByText(aporiaPl.dialog.endedCrisis)).toBeTruthy();
    expect(screen.queryByText('DIALOG')).toBeNull();
  });

  it('keeps the typed text and says so when the guide is busy', async () => {
    fakeServer(detail(1, { dialog: [{ mode: 'self', role: 'ai', body: 'Pytanie?', createdAt: REVEALED }], dialogTurnsUsed: 1 }), {
      dialog: () => json({ code: 'busy', message: 'RAW' }, 409),
    });
    mount();
    await screen.findByText('Pytanie?');
    fireEvent.change(textbox(), { target: { value: 'Nie wiem' } });
    fireEvent.click(screen.getByRole('button', { name: aporiaPl.dialog.send }));
    expect(await screen.findByText(aporiaPl.errors.busy)).toBeTruthy();
    expect(textbox().value).toBe('Nie wiem');
    expect(screen.queryByText('RAW')).toBeNull();
  });

  it('disables the input and says so when the turns are used up', async () => {
    fakeServer(detail(1, { dialog: [{ mode: 'self', role: 'ai', body: 'Ostatnie?', createdAt: REVEALED }], dialogTurns: 1, dialogTurnsUsed: 1 }));
    mount();
    await screen.findByText('Ostatnie?');
    expect(textbox().disabled).toBe(true);
    expect(screen.getByText(aporiaPl.errors.turnLimit)).toBeTruthy();
    const panel = screen.getByRole('region', { name: 'DIALOG' });
    for (const chip of within(panel).getAllByRole('button', { pressed: false })) expect((chip as HTMLButtonElement).disabled).toBe(true);
  });

  it('disables the input when the server answers turn-limit', async () => {
    fakeServer(detail(1, { dialog: [{ mode: 'self', role: 'ai', body: 'Pytanie?', createdAt: REVEALED }], dialogTurnsUsed: 1 }), {
      dialog: () => json({ code: 'turn-limit', message: 'RAW' }, 409),
    });
    mount();
    await screen.findByText('Pytanie?');
    fireEvent.change(textbox(), { target: { value: 'Dalej' } });
    fireEvent.click(screen.getByRole('button', { name: aporiaPl.dialog.send }));
    expect(await screen.findByText(aporiaPl.errors.turnLimit)).toBeTruthy();
    expect(textbox().disabled).toBe(true);
  });

  it('explains a refused spread analysis with a remediation hint', async () => {
    fakeServer(detail(3), { dialog: () => json({ code: 'spread-needs-two', message: 'RAW' }, 400) });
    mount();
    await openPanel();
    fireEvent.click(screen.getByRole('button', { name: /Analiza rozkładu/ }));
    expect(await screen.findByText('Analiza rozkładu wymaga co najmniej dwóch kart. Wybierz inny tryb.')).toBeTruthy();
  });

  it('moves focus to the message box after the first mode choice and after a chip switch', async () => {
    fakeServer(detail(3));
    mount();
    await openPanel();
    fireEvent.click(screen.getByRole('button', { name: /Konfrontacja/ }));
    await screen.findByRole('button', { name: 'Konfrontacja', pressed: true });
    await waitFor(() => expect(document.activeElement).toBe(textbox()));
    const chip = screen.getByRole('button', { name: 'Samodzielna refleksja', pressed: false });
    chip.focus();
    fireEvent.click(chip);
    await screen.findByRole('button', { name: 'Samodzielna refleksja', pressed: true });
    await waitFor(() => expect(document.activeElement).toBe(textbox()));
  });

  it('shows no panel for a closed session without a dialog, and a closed thread read-only', async () => {
    fakeServer(detail(1, { status: 'closed' }));
    const first = mount();
    await screen.findByRole('heading', { level: 1 });
    expect(screen.queryByText('DIALOG')).toBeNull();
    first.unmount();
    fakeServer(detail(1, { status: 'closed', dialog: [{ mode: 'self', role: 'ai', body: 'Zamknięte pytanie?', createdAt: REVEALED }], dialogTurnsUsed: 1 }));
    mount();
    expect(await screen.findByText('Zamknięte pytanie?')).toBeTruthy();
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.queryByRole('group', { name: aporiaPl.dialog.switchMode })).toBeNull();
    expect(screen.queryByRole('button', { name: aporiaPl.dialog.collapse })).toBeNull();
    expect(screen.queryByText(INTRO)).toBeNull();
  });

  it('fits a 375 px phone: full-width rows, 44 px targets, 16 px text', async () => {
    fakeServer(detail(3, { dialog: [{ mode: 'self', role: 'ai', body: 'Pytanie?', createdAt: REVEALED }], dialogTurnsUsed: 1 }));
    mount();
    await screen.findByText('Pytanie?');
    const panel = screen.getByRole('region', { name: 'DIALOG' });
    expect(panel.querySelector('[class*="w-["], [class*="min-w-["]')).toBeNull();
    for (const b of Array.from(panel.querySelectorAll('button'))) expect(b.className).toMatch(/(^|\s)min-h-11(\s|$)/);
    expect(textbox().className).toMatch(/(^|\s)w-full(\s|$)/);
    expect(textbox().className).toMatch(/(^|\s)text-base(\s|$)/);
    expect(screen.getByRole('button', { name: aporiaPl.dialog.finish }).className).toMatch(/(^|\s)min-h-11(\s|$)/);
    for (const link of screen.queryAllByRole('link')) expect(link.className).toMatch(/(^|\s)min-h-11(\s|$)/);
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
    expect(fetchMock.mock.calls.filter((c) => String(c[0]).includes('/home'))).toHaveLength(1);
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

describe('SessionPage — Wgląd Atlasu', () => {
  const READING = 'Karta może wskazywać na napięcie.\n\n- Pierwsza wskazówka.\n\nCo w tym chronisz?';
  const saveReading: AtlasHandler = (pos, state) => {
    const c = state.cards[pos];
    if (c) c.atlasInsight = READING;
    return json({ text: READING });
  };
  const atlasButtons = () => screen.queryAllByRole('button', { name: aporiaPl.card.atlasInsight });

  it('offers the button only on a revealed card of an open session with no reading', async () => {
    fakeServer(detail(3));
    mount();
    await screen.findByRole('heading', { level: 1 });
    expect(atlasButtons().length).toBeGreaterThan(0);
    for (const b of atlasButtons()) expect(b.className).toMatch(/min-h-11/);
  });
  it('is absent before the card is revealed', async () => {
    fakeServer(detail(1, {}, { revealedAt: null }));
    mount();
    await screen.findByRole('heading', { level: 1 });
    expect(atlasButtons()).toHaveLength(0);
  });
  it('fires one request per click, shows the loading state, then the reading under its heading in both layouts, and drops the button', async () => {
    let release: () => void = () => {};
    const gate = new Promise<void>((r) => { release = r; });
    const { fetchMock } = fakeServer(detail(3), { atlas: async (pos, state) => { await gate; return saveReading(pos, state); } });
    mount();
    await screen.findByRole('heading', { level: 1 });
    const all = atlasButtons();
    expect(all.length).toBeGreaterThanOrEqual(2);
    fireEvent.click(all[0]!);
    await waitFor(() => expect([all[0]!, all.at(-1)!].every((b) => b.getAttribute('aria-busy') === 'true' && (b as HTMLButtonElement).disabled)).toBe(true));
    expect(screen.getAllByText(aporiaPl.card.atlasInsightLoading).length).toBeGreaterThan(0);
    release();
    await waitFor(() => expect(screen.getAllByText(/Pierwsza wskazówka\./).length).toBeGreaterThanOrEqual(2));
    expect(screen.getAllByRole('heading', { name: aporiaPl.card.atlasInsight }).length).toBeGreaterThanOrEqual(2);
    expect(calls(fetchMock).filter((c) => c.includes('atlas-insight'))).toEqual(['POST /sessions/s1/cards/0/atlas-insight']);
    await waitFor(() => expect(atlasButtons().length).toBe(2));
    expect(all.at(-1)!.isConnected).toBe(false);
  });
  it('calls the crisis screen when the answer is a crisis', async () => {
    fakeServer(detail(1), { atlas: (_pos, state) => { state.status = 'crisis'; return json({ crisis: true }); } });
    mount();
    fireEvent.click(await screen.findByRole('button', { name: aporiaPl.card.atlasInsight }));
    expect(await screen.findByText(aporiaPl.dialog.endedCrisis)).toBeTruthy();
  });
  it('shows a Polish error, not the raw message, for a budget refusal and keeps the button', async () => {
    fakeServer(detail(1), { atlas: () => json({ code: 'ai-budget', message: 'RAW' }, 503) });
    mount();
    fireEvent.click(await screen.findByRole('button', { name: aporiaPl.card.atlasInsight }));
    expect(await screen.findByText(aporiaPl.errors.aiBudget)).toBeTruthy();
    expect(screen.queryByText('RAW')).toBeNull();
    expect(atlasButtons()).toHaveLength(1);
  });
  it('shows a saved reading and no button once the session is closed', async () => {
    fakeServer(detail(1, { status: 'closed' }, { atlasInsight: READING }));
    mount();
    expect(await screen.findByRole('heading', { name: aporiaPl.card.atlasInsight })).toBeTruthy();
    expect(screen.getByText(/Pierwsza wskazówka\./)).toBeTruthy();
    expect(atlasButtons()).toHaveLength(0);
  });
  it('shows neither heading nor button for a closed session without a reading', async () => {
    fakeServer(detail(1, { status: 'closed' }));
    mount();
    await screen.findByRole('heading', { level: 1 });
    expect(screen.queryByRole('heading', { name: aporiaPl.card.atlasInsight })).toBeNull();
    expect(atlasButtons()).toHaveLength(0);
  });
});
