import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { initI18n, addAppNamespace } from '@cortex/platform-i18n';
import { aporiaPl } from '../../src/web/locales/pl';
import { aporiaEn } from '../../src/web/locales/en';
import type { CardView } from '../../src/web/api';
import { SessionPage } from '../../src/web/pages/SessionPage';

beforeAll(async () => {
  await initI18n('pl');
  await addAppNamespace('aporia', { pl: async () => aporiaPl, en: async () => aporiaEn }, 'pl');
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const base: CardView = { id: 'x', group: 'major', number: null, name: 'X', subtitle: 'Sub', essence: null, potential: 'P', shadow: 'S', question: 'Q?', move: 'Ruch-', imagePath: null };
const REVEALED = '2026-12-05T10:00:00.000Z';
const sessionCard = (pos: number, revealed: boolean) => ({
  positionIdx: pos, card: { ...base, id: `c${pos}`, name: `Karta ${pos + 1}`, move: `Ruch-${pos + 1}` }, insight: null as string | null, moveAccepted: false, rejected: false,
  revealedAt: revealed ? REVEALED : null, checkinDueAt: null, checkinNote: null, checkinAt: null, aiTurns: 0, messages: [],
});
const detail = (n: number, revealed: number[] = []) => ({
  id: 's1', status: 'open', locale: 'pl', situation: 'Sytuacja', createdAt: '', closedAt: null, dialog: [], dialogTurns: 8, dialogTurnsUsed: 0,
  spread: { id: n, slug: `s${n}`, cardCount: n, name: 'Rozkład', purpose: '', positions: Array.from({ length: n }, (_, i) => ({ idx: i, label: `Pozycja-${i + 1}`, meaning: `Znaczenie ${i + 1}` })) },
  cards: Array.from({ length: n }, (_, i) => sessionCard(i, revealed.includes(i))),
});
type Detail = ReturnType<typeof detail>;

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
function fakeServer(initial: Detail, opts: { patchStatus?: number; revealStatus?: number } = {}) {
  const state: Detail = structuredClone(initial);
  const fetchMock = vi.fn().mockImplementation(async (url: string, init?: RequestInit) => {
    const path = String(url).replace('/api/a/aporia', '');
    const method = init?.method ?? 'GET';
    if (method === 'GET') return json(state);
    const reveal = /\/cards\/(\d+)\/reveal$/.exec(path);
    if (reveal && opts.revealStatus) return json({ code: 'internal', message: 'RAW' }, opts.revealStatus);
    if (reveal) { const c = state.cards[Number(reveal[1])]; if (c) c.revealedAt = REVEALED; return new Response(null, { status: 204 }); }
    const patch = /\/cards\/(\d+)$/.exec(path);
    if (method === 'PATCH' && patch && opts.patchStatus) return json({ code: 'internal', message: 'RAW' }, opts.patchStatus);
    if (method === 'PATCH' && patch) { Object.assign(state.cards[Number(patch[1])] ?? {}, JSON.parse(String(init?.body))); return new Response(null, { status: 204 }); }
    return json({ code: 'not-found', message: 'RAW' }, 404);
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}
const calls = (m: ReturnType<typeof vi.fn>) => m.mock.calls.map((c) => `${(c[1] as RequestInit | undefined)?.method ?? 'GET'} ${String(c[0]).replace('/api/a/aporia', '')}`);
const mount = () => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter initialEntries={['/s/s1']} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}><Routes><Route path="/s/:id" element={<SessionPage />} /></Routes></MemoryRouter>
  </QueryClientProvider>,
);
const grid = async () => within(await screen.findByRole('group', { name: aporiaPl.card.board }));
const panel = () => document.querySelector('section[aria-live="polite"]') as HTMLElement;

describe('SpreadBoard', () => {
  it('renders a phone list and a desktop grid, one item per card', async () => {
    fakeServer(detail(3));
    mount();
    const g = await screen.findByRole('group', { name: aporiaPl.card.board });
    expect(g.className).toMatch(/(^|\s)hidden(\s|$)/);
    expect(g.className).toMatch(/(^|\s)md:grid(\s|$)/);
    const list = document.querySelector('ol.md\\:hidden') as HTMLElement;
    expect(within(list).getAllByRole('listitem')).toHaveLength(3);
    expect(within(g).getAllByRole('button')).toHaveLength(3);
  });

  it('reveals a face-down grid card once and selects it, then shows its keyword and controls in the panel', async () => {
    const fetchMock = fakeServer(detail(3));
    mount();
    const g = await grid();
    fireEvent.click(g.getAllByRole('button', { name: aporiaPl.card.reveal })[1] as HTMLElement);
    await waitFor(() => expect(within(panel()).getByText('Karta 2')).toBeTruthy());
    expect(calls(fetchMock).filter((c) => c.startsWith('POST'))).toEqual(['POST /sessions/s1/cards/1/reveal']);
    expect(g.getByRole('button', { name: 'Karta 2' }).getAttribute('aria-pressed')).toBe('true');
    expect(within(panel()).getByRole('button', { name: aporiaPl.card.rejected })).toBeTruthy();
  });

  it('moves the panel to the revealed card that is clicked', async () => {
    fakeServer(detail(3, [0, 1]));
    mount();
    const g = await grid();
    expect(within(panel()).getByText('Karta 1')).toBeTruthy();
    fireEvent.click(g.getByRole('button', { name: 'Karta 2' }));
    expect(within(panel()).getByText('Karta 2')).toBeTruthy();
    expect(within(panel()).queryByText('Karta 1')).toBeNull();
    expect(g.getByRole('button', { name: 'Karta 1' }).getAttribute('aria-pressed')).toBe('false');
  });

  it('gives revealed compact faces the card palette: ivory arcana, accent axiom; face-down cards keep the back', async () => {
    const d = detail(3, [0, 1]);
    const [first, second] = d.cards;
    if (!first || !second) throw new Error('fixture needs three cards');
    first.card = { ...first.card, imagePath: '/apps/aporia/cards/arcana-01.svg' };
    second.card = { ...second.card, group: 'axiom', imagePath: '/apps/aporia/cards/axiom-czas.svg' };
    fakeServer(d);
    mount();
    const g = await grid();
    const arcana = g.getByRole('button', { name: 'Karta 1' });
    const axiom = g.getByRole('button', { name: 'Karta 2' });
    const down = g.getByRole('button', { name: aporiaPl.card.reveal });
    expect([arcana.dataset.variant, axiom.dataset.variant, down.dataset.variant]).toEqual(['arcana', 'axiom', undefined]);
    for (const face of [arcana, axiom]) {
      expect(face.className.split(' ')).toContain('aporia-face');
      expect(face.className.split(' ')).not.toContain('bg-ap-card');
    }
    expect(down.className.split(' ')).toContain('bg-ap-card');
  });

  it('shows the number on a revealed arcana face with no symbol, and the accent face for a symbol-less axiom', async () => {
    const d = detail(2, [0, 1]);
    const [first, second] = d.cards;
    if (!first || !second) throw new Error('fixture needs two cards');
    first.card = { ...first.card, group: 'arcana', number: 23 };
    second.card = { ...second.card, group: 'axiom' };
    fakeServer(d);
    mount();
    const g = await grid();
    expect(g.getByRole('button', { name: /Karta 1/ }).textContent).toContain('XXIII');
    expect(g.getByRole('button', { name: /Karta 1/ }).textContent).not.toContain('undefined');
    expect(g.getByRole('button', { name: /Karta 2/ }).dataset.variant).toBe('axiom');
  });

  it('selects the revealed card on load', async () => {
    fakeServer(detail(3, [2]));
    mount();
    const g = await grid();
    expect(g.getByRole('button', { name: 'Karta 3' }).getAttribute('aria-pressed')).toBe('true');
    expect(within(panel()).getByText('Karta 3')).toBeTruthy();
  });

  it('caps the grid at 5 columns for 10 positions and keeps 44 px cells', async () => {
    fakeServer(detail(10));
    mount();
    const g = await screen.findByRole('group', { name: aporiaPl.card.board });
    expect(g.className).toContain('md:grid-cols-[repeat(min(10,5),minmax(0,1fr))]');
    for (const b of within(g).getAllByRole('button')) expect(b.className).toMatch(/(^|\s)min-h-11(\s|$)/);
  });

  it('renders no board for a single card', async () => {
    fakeServer(detail(1));
    mount();
    await screen.findByRole('heading', { level: 1 });
    expect(screen.queryByRole('group', { name: aporiaPl.card.board })).toBeNull();
    expect(document.querySelector('section[aria-live="polite"]')).toBeNull();
  });

  it('saves the insight, "Nie pasuje" and the move from the panel exactly like the phone list', async () => {
    const fetchMock = fakeServer(detail(2, [0]));
    mount();
    await grid();
    const p = within(panel());
    fireEvent.click(p.getByRole('button', { name: aporiaPl.card.rejected }));
    await waitFor(() => expect(calls(fetchMock)).toContain('PATCH /sessions/s1/cards/0'));
    fireEvent.click(p.getByRole('checkbox'));
    const input = p.getByLabelText(/Twój wgląd/);
    fireEvent.change(input, { target: { value: ' wgląd ' } });
    fireEvent.blur(input);
    await waitFor(() => expect(calls(fetchMock).filter((c) => c.startsWith('PATCH'))).toHaveLength(3));
    const bodies = fetchMock.mock.calls.filter((c) => (c[1] as RequestInit | undefined)?.method === 'PATCH').map((c) => JSON.parse(String((c[1] as RequestInit).body)) as unknown);
    expect(bodies).toEqual([{ rejected: true }, { moveAccepted: true }, { insight: 'wgląd' }]);
  });

  it('keeps one insight draft per card across both layouts so finish saves it', async () => {
    const fetchMock = fakeServer(detail(2, [0]));
    mount();
    await grid();
    fireEvent.change(within(panel()).getByLabelText(/Twój wgląd/), { target: { value: 'z panelu' } });
    const list = document.querySelector('ol.md\\:hidden') as HTMLElement;
    expect((within(list).getByLabelText(/Twój wgląd/) as HTMLInputElement).value).toBe('z panelu');
    fireEvent.click(screen.getByRole('button', { name: aporiaPl.dialog.finish }));
    await waitFor(() => expect(calls(fetchMock)).toContain('POST /sessions/s1/close'));
    expect(calls(fetchMock).filter((c) => c.startsWith('PATCH'))).toEqual(['PATCH /sessions/s1/cards/0']);
  });

  it('does not carry a failed "Nie pasuje" from one card to the next selected card', async () => {
    fakeServer(detail(2, [0, 1]), { patchStatus: 500 });
    mount();
    const g = await grid();
    fireEvent.click(within(panel()).getByRole('button', { name: aporiaPl.card.rejected }));
    expect(await within(panel()).findByText(aporiaPl.errors.internal)).toBeTruthy();
    fireEvent.click(g.getByRole('button', { name: 'Karta 2' }));
    expect(within(panel()).getByText('Karta 2')).toBeTruthy();
    expect(within(panel()).queryByText(aporiaPl.errors.internal)).toBeNull();
    expect(within(panel()).getByRole('button', { name: aporiaPl.card.rejected }).getAttribute('aria-pressed')).toBe('false');
  });

  it('names the card whose reveal failed in the desktop alert', async () => {
    fakeServer(detail(3), { revealStatus: 500 });
    mount();
    const g = await grid();
    fireEvent.click(g.getAllByRole('button', { name: aporiaPl.card.reveal })[1] as HTMLElement);
    const alerts = await screen.findAllByText(new RegExp(`Pozycja 2 · Pozycja-2: ${aporiaPl.errors.internal}`));
    expect(alerts.length).toBeGreaterThan(0);
  });
});
