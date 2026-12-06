import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { initI18n, addAppNamespace } from '@cortex/platform-i18n';
import { aporiaPl } from '../../src/web/locales/pl';
import { aporiaEn } from '../../src/web/locales/en';
import { SpreadsAdmin } from '../../src/web/admin/SpreadsAdmin';

beforeAll(async () => {
  await initI18n('pl');
  await addAppNamespace('aporia', { pl: async () => aporiaPl, en: async () => aporiaEn }, 'pl');
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const author = { updatedAt: null, updatedBy: null, updatedByName: null };
const list = {
  mainLanguage: 'pl',
  spreads: [{
    id: 4, slug: 'dwa-lustra', cardCount: 2, status: 'published', sort: 1, translations: { pl: 'complete', en: 'partial' }, ...author,
    slots: [{ idx: 0, status: 'active' }, { idx: 1, status: 'archived' }, { idx: 2, status: 'active' }],
    texts: {
      pl: { name: 'Dwa lustra', purpose: 'Spojrzenie z dwóch stron', positions: [
        { idx: 0, label: 'Ja', meaning: 'Jak siebie widzę' }, { idx: 1, label: 'Dawne', meaning: 'Zarchiwizowane' }, { idx: 2, label: 'Ty', meaning: 'Jak widzi mnie świat' },
      ] },
      en: { name: 'Two mirrors', purpose: '', positions: [{ idx: 0, label: 'Me', meaning: '' }, { idx: 2, label: '', meaning: '' }] },
    },
  }, {
    id: 5, slug: 'stary', cardCount: 1, status: 'archived', sort: 2, translations: { pl: 'complete', en: 'missing' }, ...author,
    slots: [{ idx: 0, status: 'active' }],
    texts: { pl: { name: 'Stary rozkład', purpose: 'p', positions: [{ idx: 0, label: 'L', meaning: 'M' }] } },
  }],
};
const ok = () => new Response(null, { status: 204 });
const lastCall = (fetchMock: ReturnType<typeof vi.fn>, path: string) => {
  const calls = fetchMock.mock.calls as [string, RequestInit | undefined][];
  const init = calls.filter(([url, i]) => url.endsWith(path) && i?.method !== undefined).at(-1)?.[1];
  if (!init) throw new Error(`no write to ${path}`);
  return { method: init.method, body: JSON.parse(String(init.body)) as unknown };
};
const spread = (name: string) => screen.getByText(name, { selector: 'summary > span' }).closest('details')!;
async function openSpread(name = 'Dwa lustra') {
  const title = await screen.findByText(name, { selector: 'summary > span' });
  fireEvent.click(title);
  return spread(name);
}
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const wrap = () => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><SpreadsAdmin /></QueryClientProvider>);

describe('SpreadsAdmin', () => {
  it('renders one form in one column with the main language first and the English state in the picker', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json(list)));
    wrap();
    const summary = (await screen.findByText('Dwa lustra', { selector: 'summary > span' })).closest('summary')!;
    expect(spread('Dwa lustra').open).toBe(false);
    expect(spread('Nowy rozkład').open).toBe(false);
    expect(summary.className).toMatch(/(^|\s)min-h-11(\s|$)/);
    await openSpread();
    expect(spread('Dwa lustra').open).toBe(true);
    expect(within(spread('Dwa lustra')).getAllByRole('textbox').length).toBe(2 + 2 * 2 + 2);
    const picker = screen.getByLabelText('Tłumaczenie') as HTMLSelectElement;
    expect([...picker.options].map((o) => [o.value, o.textContent])).toEqual([['pl', 'polski (główny)'], ['en', 'angielski — częściowe']]);
    const name = within(spread('Dwa lustra')).getByLabelText('Nazwa') as HTMLInputElement;
    expect(name.value).toBe('Dwa lustra');
    fireEvent.change(name, { target: { value: 'Szkic' } });
    fireEvent.click(summary);
    expect(spread('Dwa lustra').open).toBe(false);
    await openSpread();
    expect(name.value).toBe('Szkic');
    expect(document.body.innerHTML).not.toMatch(/grid-cols-2/);
  });

  it('shows the Polish text above each field when EN is picked and saves every position to /texts/en', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(json(list)).mockResolvedValueOnce(new Response(null, { status: 204 })).mockResolvedValue(json(list));
    vi.stubGlobal('fetch', fetchMock);
    wrap();
    await openSpread();
    fireEvent.change(screen.getByLabelText('Tłumaczenie'), { target: { value: 'en' } });
    const source = screen.getAllByText('Jak widzi mnie świat').find((el) => el.tagName === 'P')!;
    expect(source.className).toMatch(/text-stone-600/);
    expect(screen.getAllByText('Dwa lustra').some((el) => el.tagName === 'P')).toBe(true);
    expect((within(spread('Dwa lustra')).getByLabelText('Nazwa') as HTMLInputElement).value).toBe('Two mirrors');
    fireEvent.change(within(spread('Dwa lustra')).getByLabelText('Znaczenie 2'), { target: { value: 'How the world sees me' } });
    fireEvent.click(screen.getAllByRole('button', { name: 'Zapisz' })[0]!);
    expect(await screen.findByText('Zapisano.')).toBeTruthy();
    const [url, init] = fetchMock.mock.calls[1] as [string, RequestInit];
    expect(url).toContain('/admin/spreads/4/texts/en');
    expect(init.method).toBe('PUT');
    expect(JSON.parse(String(init.body))).toEqual({
      name: 'Two mirrors', purpose: '',
      positions: [{ idx: 0, label: 'Me', meaning: '' }, { idx: 2, label: '', meaning: 'How the world sees me' }],
    });
  });

  it('shows the translated main-required error', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(json(list)).mockResolvedValueOnce(json({ code: 'main-required', message: 'raw' }, 400)).mockResolvedValue(json(list));
    vi.stubGlobal('fetch', fetchMock);
    wrap();
    await openSpread();
    fireEvent.click(screen.getAllByRole('button', { name: 'Zapisz' })[0]!);
    expect((await screen.findByRole('alert')).textContent).toBe(aporiaPl.errors.mainRequired);
  });

  it('adds a spread with its name, purpose and first position', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(json(list)).mockResolvedValueOnce(json(list.spreads[0], 201)).mockResolvedValue(json(list));
    vi.stubGlobal('fetch', fetchMock);
    wrap();
    await openSpread('Nowy rozkład');
    const form = within(screen.getByRole('form', { name: 'Nowy rozkład' }));
    fireEvent.change(form.getByLabelText('Nazwa'), { target: { value: 'Ślepy punkt' } });
    fireEvent.change(form.getByLabelText('Cel'), { target: { value: 'Gdy coś jest zbyt oczywiste' } });
    fireEvent.change(form.getByLabelText('Etykieta 1'), { target: { value: 'Co zakładam' } });
    fireEvent.change(form.getByLabelText('Znaczenie 1'), { target: { value: 'Założenie' } });
    fireEvent.click(form.getByRole('button', { name: 'Dodaj rozkład' }));
    expect(await screen.findByText('Dodano.')).toBeTruthy();
    expect(lastCall(fetchMock, '/admin/spreads')).toEqual({
      method: 'POST', body: { name: 'Ślepy punkt', purpose: 'Gdy coś jest zbyt oczywiste', positions: [{ label: 'Co zakładam', meaning: 'Założenie' }] },
    });
  });

  it('adds a position to a spread', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(json(list)).mockResolvedValueOnce(json(list.spreads[0], 201)).mockResolvedValue(json(list));
    vi.stubGlobal('fetch', fetchMock);
    wrap();
    await openSpread();
    const form = within(within(spread('Dwa lustra')).getByRole('form', { name: 'Dodaj pozycję' }));
    fireEvent.change(form.getByLabelText('Etykieta'), { target: { value: 'Trzecie' } });
    fireEvent.change(form.getByLabelText('Znaczenie'), { target: { value: 'Co dalej' } });
    fireEvent.click(form.getByRole('button', { name: 'Dodaj pozycję' }));
    await vi.waitFor(() => { expect(lastCall(fetchMock, '/admin/spreads/4/slots')).toEqual({ method: 'POST', body: { label: 'Trzecie', meaning: 'Co dalej' } }); });
  });

  it('archives an active position and restores an archived one', async () => {
    const fetchMock = vi.fn().mockImplementation(async (_url: string, init?: RequestInit) => (init?.method ? ok() : json(list)));
    vi.stubGlobal('fetch', fetchMock);
    wrap();
    await openSpread();
    const editor = within(spread('Dwa lustra'));
    fireEvent.click(within(editor.getByRole('group', { name: 'Pozycja 2' })).getByRole('button', { name: 'Archiwizuj pozycję' }));
    await vi.waitFor(() => { expect(lastCall(fetchMock, '/admin/spreads/4/slots/2/status')).toEqual({ method: 'POST', body: { status: 'archived' } }); });
    fireEvent.click(editor.getByText('Zarchiwizowane pozycje (1)'));
    const archived = editor.getByText('Dawne').closest('li')!;
    fireEvent.click(within(archived).getByRole('button', { name: 'Przywróć' }));
    await vi.waitFor(() => { expect(lastCall(fetchMock, '/admin/spreads/4/slots/1/status')).toEqual({ method: 'POST', body: { status: 'active' } }); });
  });

  it('shows the Polish last-slot message when the last position cannot be archived', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(json(list)).mockResolvedValueOnce(json({ code: 'last-slot', message: 'raw' }, 409)).mockResolvedValue(json(list));
    vi.stubGlobal('fetch', fetchMock);
    wrap();
    await openSpread();
    fireEvent.click(within(within(spread('Dwa lustra')).getByRole('group', { name: 'Pozycja 1' })).getByRole('button', { name: 'Archiwizuj pozycję' }));
    expect((await screen.findByRole('alert')).textContent).toBe('Rozkład potrzebuje co najmniej jednej pozycji. Dodaj nową, zanim zarchiwizujesz tę.');
  });

  it('shows the Polish last-spread message when the only published spread cannot be archived', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(json(list)).mockResolvedValueOnce(json({ code: 'last-spread', message: 'raw' }, 409)).mockResolvedValue(json(list)));
    wrap();
    await openSpread();
    fireEvent.click(within(spread('Dwa lustra')).getByRole('button', { name: 'Archiwizuj rozkład' }));
    expect((await screen.findByRole('alert')).textContent).toBe(aporiaPl.errors.lastSpread);
    expect(document.body.textContent).not.toContain('raw');
  });

  it('archives a spread and restores an archived one as a draft', async () => {
    const fetchMock = vi.fn().mockImplementation(async (_url: string, init?: RequestInit) => (init?.method ? ok() : json(list)));
    vi.stubGlobal('fetch', fetchMock);
    wrap();
    await openSpread();
    fireEvent.click(within(spread('Dwa lustra')).getByRole('button', { name: 'Archiwizuj rozkład' }));
    await vi.waitFor(() => { expect(lastCall(fetchMock, '/admin/spreads/4/status')).toEqual({ method: 'POST', body: { status: 'archived' } }); });
    expect(screen.queryByText('Stary rozkład', { selector: 'summary > span' })).toBeNull();
    fireEvent.click(screen.getByText('Zarchiwizowane rozkłady (1)'));
    fireEvent.click(within(screen.getByText('Stary rozkład').closest('li')!).getByRole('button', { name: 'Przywróć' }));
    await vi.waitFor(() => { expect(lastCall(fetchMock, '/admin/spreads/5/status')).toEqual({ method: 'POST', body: { status: 'draft' } }); });
  });

  it('explains a refused publish when the main language is incomplete', async () => {
    const draft = { ...list, spreads: [{ ...list.spreads[0], status: 'draft' }] };
    const fetchMock = vi.fn().mockResolvedValueOnce(json(draft))
      .mockResolvedValueOnce(json({ code: 'main-incomplete', message: 'raw', ids: ['dwa-lustra'], total: 1 }, 409)).mockResolvedValue(json(draft));
    vi.stubGlobal('fetch', fetchMock);
    wrap();
    await openSpread();
    fireEvent.click(screen.getByRole('button', { name: 'Opublikuj' }));
    expect((await screen.findByRole('alert')).textContent).toBe(aporiaPl.admin.spread.mainIncomplete);
  });
});
