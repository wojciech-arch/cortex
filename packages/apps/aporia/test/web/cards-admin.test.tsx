import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { initI18n, addAppNamespace } from '@cortex/platform-i18n';
import { aporiaPl } from '../../src/web/locales/pl';
import { aporiaEn } from '../../src/web/locales/en';
import { SymbolPicker } from '../../src/web/admin/SymbolPicker';
import { CardsAdmin } from '../../src/web/admin/CardsAdmin';
import { SettingsAdmin } from '../../src/web/admin/SettingsAdmin';
import appWeb from '../../src/web/index';

let i18n: Awaited<ReturnType<typeof initI18n>>;
beforeAll(async () => {
  i18n = await initI18n('pl');
  await addAppNamespace('aporia', { pl: async () => aporiaPl, en: async () => aporiaEn }, 'en');
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const konstrukcja = { name: 'KONSTRUKCJA', subtitle: 'Porządek i nieprzewidywalność', archetype: 'Architekt', essence: 'e', potential: 'p', shadow: 's', question: 'q', move: 'm', authorNotes: 'Lazarus i Folkman' };
const author = { imagePath: null, updatedAt: '2026-12-06T10:00:00.000Z', updatedBy: 'a1', updatedByName: 'Anna Admin' };
const symbols = Array.from({ length: 25 }, (_, i) => ({ id: `symbol-${i + 1}`, path: `/apps/aporia/cards/symbol-${i + 1}.svg` }));
const list = {
  mainLanguage: 'pl',
  progress: { arcana: { published: 21, target: 22 }, axioms: { published: 3, target: 3 } },
  cards: [
    { id: 'arcana-01', group: 'arcana', number: 1, status: 'published', ...author, texts: { pl: konstrukcja }, translations: { pl: 'complete', en: 'missing' } },
    { id: 'architekt', group: 'major', number: null, status: 'retired', ...author, updatedByName: null, texts: { pl: { ...konstrukcja, name: 'Architekt', archetype: null, essence: null, authorNotes: null } }, translations: { pl: 'complete', en: 'missing' } },
  ],
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const seq = (...makers: Array<() => Response>) => {
  let n = 0;
  return vi.fn((url: string) => {
    if (url.endsWith('/admin/cards/symbols')) return Promise.resolve(json({ symbols }));
    const make = makers[Math.min(n++, makers.length - 1)]!;
    return Promise.resolve(make());
  });
};
const apiCalls = (m: ReturnType<typeof vi.fn>) => m.mock.calls.filter((c) => !(c[0] as string).endsWith('/admin/cards/symbols')) as Array<[string, RequestInit]>;
const wrap = (ui: React.ReactElement) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>);

describe('CardsAdmin', () => {
  it('shows only the count once arcana pass the original 22, never 23/22', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json({ ...list, progress: { arcana: { published: 23, target: 22 }, axioms: { published: 3, target: 3 } } })));
    wrap(<CardsAdmin />);
    expect(await screen.findByText('Arcana: 23, Aksjomaty: 3 / 3')).toBeTruthy();
  });

  it('shows arcana and axiom progress and lists live cards with their languages and status', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json(list)));
    wrap(<CardsAdmin />);
    expect(await screen.findByText('Arcana: 21 / 22, Aksjomaty: 3 / 3')).toBeTruthy();
    expect(screen.getAllByText('KONSTRUKCJA').length).toBeGreaterThan(0);
    expect(screen.getAllByText('pl')).toHaveLength(1);
    expect(screen.getAllByText(/opublikowana/).length).toBeGreaterThan(0);
    expect(screen.queryByText('Architekt', { selector: 'td button' })).toBeNull();
  });

  it('stacks cards below md and shows the table only from md, with no text-sm on card rows', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json(list)));
    wrap(<CardsAdmin />);
    await screen.findAllByText('KONSTRUKCJA');
    const stacked = document.querySelector('ul.md\\:hidden')!;
    expect(stacked.querySelectorAll('li')).toHaveLength(1);
    expect(stacked.querySelectorAll('button')).toHaveLength(3);
    const table = document.querySelector('table')!;
    expect(table.className).toMatch(/(^|\s)hidden(\s|$)/);
    expect(table.className).toMatch(/md:table/);
    expect(stacked.innerHTML + table.innerHTML).not.toMatch(/text-sm/);
    expect(table.className).toMatch(/text-base/);
  });

  it('keeps archived cards in a collapsed Zarchiwizowane list and restores one as published', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(json(list)).mockResolvedValueOnce(new Response(null, { status: 204 })).mockResolvedValue(json(list));
    vi.stubGlobal('fetch', fetchMock);
    wrap(<CardsAdmin />);
    const summary = await screen.findByText('Zarchiwizowane (1)');
    expect((summary.closest('details') as HTMLDetailsElement).open).toBe(false);
    fireEvent.click(screen.getByText('Przywróć'));
    await waitFor(() => expect(fetchMock.mock.calls.length).toBeGreaterThan(2));
    const [url, init] = fetchMock.mock.calls[1] as [string, RequestInit];
    expect(url).toContain('/admin/cards/architekt/status');
    expect(JSON.parse(String(init.body))).toEqual({ status: 'published' });
  });

  it('archives a card with Archiwizuj, which sends the retired status', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(json(list)).mockResolvedValueOnce(new Response(null, { status: 204 })).mockResolvedValue(json(list));
    vi.stubGlobal('fetch', fetchMock);
    wrap(<CardsAdmin />);
    fireEvent.click((await screen.findAllByText('Archiwizuj'))[0]!);
    await waitFor(() => expect(fetchMock.mock.calls.length).toBeGreaterThan(2));
    const [url, init] = fetchMock.mock.calls[1] as [string, RequestInit];
    expect(url).toContain('/admin/cards/arcana-01/status');
    expect(JSON.parse(String(init.body))).toEqual({ status: 'retired' });
  });

  it.each([
    ['last-card', aporiaPl.errors.lastCard],
    ['main-incomplete', aporiaPl.admin.card.mainIncomplete],
    ['number-taken', aporiaPl.errors.numberTaken],
  ])('shows translated copy for %s when a status change is refused', async (code, copy) => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(json(list)).mockResolvedValueOnce(json({ code, message: 'raw' }, 409)).mockResolvedValue(json(list)));
    wrap(<CardsAdmin />);
    fireEvent.click((await screen.findAllByText('Archiwizuj'))[0]!);
    await waitFor(() => expect(screen.getByRole('alert').textContent).toBe(copy));
    expect(document.body.textContent).not.toContain('raw');
  });

  it('shows who last changed the card in the editor, and the deleted-user label when the name is gone', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json(list)));
    wrap(<CardsAdmin />);
    fireEvent.click((await screen.findAllByText('KONSTRUKCJA'))[0]!);
    expect(screen.getByText(/Ostatnia zmiana: .* · Anna Admin/)).toBeTruthy();
    cleanup();
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json({ ...list, cards: [{ ...list.cards[0], updatedByName: null }] })));
    wrap(<CardsAdmin />);
    fireEvent.click((await screen.findAllByText('KONSTRUKCJA'))[0]!);
    expect(screen.getByText(/· \(usunięty użytkownik\)/)).toBeTruthy();
  });

  it('edits the archetype and author notes in the main language, and sends blank optional fields as null', async () => {
    const fetchMock = seq(() => json(list), () => json(list.cards[0]), () => json(list));
    vi.stubGlobal('fetch', fetchMock);
    wrap(<CardsAdmin />);
    fireEvent.click((await screen.findAllByText('KONSTRUKCJA'))[0]!);
    expect((screen.getByLabelText('Archetyp (tylko admin)') as HTMLInputElement).value).toBe('Architekt');
    expect((screen.getByLabelText('Zaplecze autorskie (tylko admin)') as HTMLTextAreaElement).value).toBe('Lazarus i Folkman');
    fireEvent.change(screen.getByLabelText('Cień'), { target: { value: '' } });
    fireEvent.click(screen.getByText('Zapisz'));
    expect(await screen.findByText('Zapisano.')).toBeTruthy();
    const [url, init] = apiCalls(fetchMock)[1]!;
    expect(url).toContain('/admin/cards/arcana-01');
    expect(url).not.toContain('/texts/');
    expect(JSON.parse(String(init.body))).toEqual({ group: 'arcana', number: 1, texts: { pl: { ...konstrukcja, shadow: null } } });
  });

  describe('symbol', () => {
    const withSymbol = { ...list, cards: [{ ...list.cards[0], imagePath: '/apps/aporia/cards/symbol-3.svg' }, list.cards[1]] };
    const routed = (data: unknown) => vi.fn((url: string, init?: RequestInit) => {
      if (url.endsWith('/admin/cards/symbols')) return Promise.resolve(json({ symbols }));
      if (init?.method === 'PUT') return Promise.resolve(json(list.cards[0]));
      return Promise.resolve(json(data));
    });
    const putBody = (fetchMock: ReturnType<typeof vi.fn>): Record<string, unknown> => {
      const call = fetchMock.mock.calls.find((c) => (c[1] as RequestInit | undefined)?.method === 'PUT') as [string, RequestInit];
      return JSON.parse(String(call[1].body)) as Record<string, unknown>;
    };
    const openEditor = async (data: unknown) => {
      const fetchMock = routed(data);
      vi.stubGlobal('fetch', fetchMock);
      wrap(<CardsAdmin />);
      fireEvent.click((await screen.findAllByText('KONSTRUKCJA'))[0]!);
      return fetchMock;
    };

    it('shows the current symbol as a 96 px preview whose alt is the symbol id', async () => {
      await openEditor(withSymbol);
      const img = await screen.findByAltText('symbol-3');
      expect(img.getAttribute('src')).toBe('/apps/aporia/cards/symbol-3.svg');
      expect(img.className).toMatch(/h-24/);
      expect(img.className).toMatch(/w-24/);
    });

    it('says Bez symbolu when the card has none', async () => {
      await openEditor(list);
      expect(await screen.findByText('Bez symbolu', { selector: 'p' })).toBeTruthy();
      expect(document.querySelector('img[src*="/cards/"].h-24')).toBeNull();
    });

    it('sends imageId only when a symbol was picked, and the preview follows the pick', async () => {
      const fetchMock = await openEditor(withSymbol);
      fireEvent.click(await screen.findByRole('button', { name: 'Symbol symbol-7' }));
      expect((await screen.findByAltText('symbol-7')).getAttribute('src')).toBe('/apps/aporia/cards/symbol-7.svg');
      fireEvent.click(screen.getByText('Zapisz'));
      await screen.findByText('Zapisano.');
      expect(putBody(fetchMock)['imageId']).toBe('symbol-7');
    });

    it('sends imageId null for Bez symbolu', async () => {
      const fetchMock = await openEditor(withSymbol);
      fireEvent.click(await screen.findByRole('button', { name: 'Bez symbolu' }));
      fireEvent.click(screen.getByText('Zapisz'));
      await screen.findByText('Zapisano.');
      expect(putBody(fetchMock)).toHaveProperty('imageId', null);
    });

    it('sends no imageId when the picker was not touched', async () => {
      const fetchMock = await openEditor(withSymbol);
      await screen.findByRole('button', { name: 'Symbol symbol-7' });
      fireEvent.click(screen.getByText('Zapisz'));
      await screen.findByText('Zapisano.');
      expect(putBody(fetchMock)).not.toHaveProperty('imageId');
    });

    it('spaces the tiles 12 px apart and shows the ivory axiom symbols on their accent face', () => {
      const mixed = [{ id: 'arcana-01', path: '/apps/aporia/cards/arcana-01.svg' }, { id: 'axiom-czas', path: '/apps/aporia/cards/axiom-czas.svg' }];
      wrap(<SymbolPicker symbols={mixed} value="axiom-czas" onChange={() => {}} />);
      const arcana = screen.getByRole('button', { name: 'Symbol arcana-01' });
      const axiom = screen.getByRole('button', { name: 'Symbol axiom-czas' });
      expect(axiom.className.split(' ')).toContain('bg-[#9e4c3b]');
      expect(axiom.className.split(' ')).not.toContain('bg-stone-200');
      expect(arcana.className.split(' ')).toContain('bg-white');
      expect(arcana.parentElement?.className.split(' ')).toContain('gap-3');
    });

    it('shows the preview but no picker in a translation', async () => {
      await openEditor(withSymbol);
      await screen.findByRole('button', { name: 'Symbol symbol-7' });
      fireEvent.change(screen.getByLabelText('Tłumaczenie'), { target: { value: 'en' } });
      expect(screen.getByAltText('symbol-3')).toBeTruthy();
      expect(screen.queryByRole('button', { name: 'Symbol symbol-7' })).toBeNull();
      expect(screen.queryByText('Symbol', { selector: 'span' })).toBeNull();
    });
  });

  it('renders one form, one column and a picker listing the main language first and English as missing', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json(list)));
    wrap(<CardsAdmin />);
    fireEvent.click((await screen.findAllByText('KONSTRUKCJA'))[0]!);
    expect(document.querySelectorAll('form')).toHaveLength(1);
    const picker = screen.getByLabelText('Tłumaczenie') as HTMLSelectElement;
    expect([...picker.options].map((o) => [o.value, o.textContent])).toEqual([['pl', 'polski (główny)'], ['en', 'angielski — brak']]);
    expect(screen.getAllByLabelText('Nazwa (słowo kluczowe)')).toHaveLength(1);
    expect(document.body.innerHTML).not.toMatch(/grid-cols-2/);
  });

  it('shows the Polish text above each field when EN is picked and saves to /texts/en', async () => {
    const fetchMock = seq(() => json(list), () => new Response(null, { status: 204 }), () => json(list));
    vi.stubGlobal('fetch', fetchMock);
    wrap(<CardsAdmin />);
    fireEvent.click((await screen.findAllByText('KONSTRUKCJA'))[0]!);
    fireEvent.change(screen.getByLabelText('Tłumaczenie'), { target: { value: 'en' } });
    const source = screen.getAllByText('KONSTRUKCJA').find((el) => el.tagName === 'P')!;
    expect(source.className).toMatch(/text-stone-600/);
    expect(screen.queryByLabelText('Identyfikator')).toBeNull();
    expect((screen.getByLabelText('Nazwa (słowo kluczowe)') as HTMLInputElement).value).toBe('');
    expect(screen.getByLabelText('Nazwa (słowo kluczowe)').getAttribute('aria-describedby')).toBe(source.id);
    fireEvent.change(screen.getByLabelText('Nazwa (słowo kluczowe)'), { target: { value: 'CONSTRUCTION' } });
    fireEvent.click(screen.getByText('Zapisz'));
    expect(await screen.findByText('Zapisano.')).toBeTruthy();
    const [url, init] = apiCalls(fetchMock)[1]!;
    expect(url).toContain('/admin/cards/arcana-01/texts/en');
    expect(init.method).toBe('PUT');
    expect(JSON.parse(String(init.body))).toMatchObject({ name: 'CONSTRUCTION', subtitle: '', essence: null });
  });

  it('shows the translated main-required error from the server', async () => {
    const fetchMock = seq(() => json(list), () => json({ code: 'main-required', message: 'raw' }, 400), () => json(list));
    vi.stubGlobal('fetch', fetchMock);
    wrap(<CardsAdmin />);
    fireEvent.click((await screen.findAllByText('KONSTRUKCJA'))[0]!);
    fireEvent.change(screen.getByLabelText('Esencja'), { target: { value: '' } });
    fireEvent.click(screen.getByText('Zapisz'));
    expect((await screen.findByRole('alert')).textContent).toBe(aporiaPl.errors.mainRequired);
    expect(document.body.textContent).not.toContain('raw');
  });

  it('shows the translated precondition when publishing is refused', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(json(list))
      .mockResolvedValueOnce(json({ code: 'precondition', message: 'raw server text' }, 409))
      .mockResolvedValue(json(list));
    vi.stubGlobal('fetch', fetchMock);
    wrap(<CardsAdmin />);
    fireEvent.click((await screen.findAllByText('Wycofaj'))[0]!);
    await waitFor(() => expect(screen.getByRole('alert').textContent).toBe(aporiaPl.errors.precondition));
    expect(document.body.textContent).not.toContain('raw server text');
  });
});

describe('AddCardForm', () => {
  const open = async (fetchMock: ReturnType<typeof vi.fn>) => {
    vi.stubGlobal('fetch', fetchMock);
    wrap(<CardsAdmin />);
    fireEvent.click(await screen.findByRole('button', { name: 'Dodaj kartę' }));
    await screen.findByLabelText('Numer');
  };
  const route = (created: Response = json({ ...list.cards[0], id: 'arcana-23' }, 201)) => vi.fn((url: string, init?: RequestInit) => {
    if (url.endsWith('/admin/cards/symbols')) return Promise.resolve(json({ symbols }));
    if (url.endsWith('/admin/cards') && init?.method === 'POST') return Promise.resolve(created);
    return Promise.resolve(json(list));
  });
  const fill = () => {
    fireEvent.change(screen.getByLabelText('Numer'), { target: { value: '23' } });
    for (const [label, value] of [['Nazwa (słowo kluczowe)', 'MASKA'], ['Podtytuł (napięcie)', 'Rola'], ['Pytanie', 'Kim jesteś?']] as const) {
      fireEvent.change(screen.getByLabelText(label), { target: { value } });
    }
  };

  it('offers a symbol picker of 26 pressed-state buttons, 44 px each, with Bez symbolu pressed first', async () => {
    await open(route());
    await waitFor(() => expect(document.querySelectorAll('[role="group"] button')).toHaveLength(26));
    const buttons = [...document.querySelectorAll<HTMLButtonElement>('[role="group"] button')];
    expect(buttons[0]!.textContent).toBe('Bez symbolu');
    expect(buttons[0]!.getAttribute('aria-pressed')).toBe('true');
    expect(buttons.slice(1).every((b) => b.className.includes('h-11') && b.className.includes('w-11'))).toBe(true);
    expect(buttons[0]!.className).toMatch(/min-h-11/);
    fireEvent.click(buttons[3]!);
    expect(buttons[3]!.getAttribute('aria-pressed')).toBe('true');
    expect(buttons[0]!.getAttribute('aria-pressed')).toBe('false');
  });

  it('asks for a number only for an arcanum', async () => {
    await open(route());
    fireEvent.change(screen.getByLabelText('Grupa'), { target: { value: 'axiom' } });
    expect(screen.queryByLabelText('Numer')).toBeNull();
    fireEvent.change(screen.getByLabelText('Grupa'), { target: { value: 'arcana' } });
    expect(screen.getByLabelText('Numer')).toBeTruthy();
  });

  it('posts the main-language text, the number and the chosen symbol, then opens the new card', async () => {
    const fetchMock = route();
    await open(fetchMock);
    await waitFor(() => expect(document.querySelectorAll('[role="group"] button')).toHaveLength(26));
    fill();
    fireEvent.click(screen.getByRole('button', { name: 'Symbol symbol-4' }));
    fireEvent.click(screen.getByRole('button', { name: 'Dodaj kartę', description: '' }));
    await waitFor(() => expect(fetchMock.mock.calls.some(([, init]) => init?.method === 'POST')).toBe(true));
    const [url, init] = fetchMock.mock.calls.find(([, i]) => i?.method === 'POST') as [string, RequestInit];
    expect(url).toMatch(/\/admin\/cards$/);
    expect(JSON.parse(String(init.body))).toEqual({
      group: 'arcana', number: 23, imageId: 'symbol-4',
      texts: { name: 'MASKA', subtitle: 'Rola', archetype: null, essence: null, potential: null, shadow: null, question: 'Kim jesteś?', move: null, authorNotes: null },
    });
    expect(await screen.findByText('Zapisano.')).toBeTruthy();
  });

  it('shows translated copy for number-taken and bad-symbol, never the raw server text', async () => {
    for (const [code, copy] of [['number-taken', aporiaPl.errors.numberTaken], ['bad-symbol', aporiaPl.errors.badSymbol]] as const) {
      await open(route(json({ code, message: 'raw' }, 400)));
      fill();
      fireEvent.click(screen.getAllByRole('button', { name: 'Dodaj kartę' }).at(-1)!);
      await waitFor(() => expect(screen.getByRole('alert').textContent).toBe(copy));
      expect(document.body.textContent).not.toContain('raw');
      cleanup();
    }
  });
});

describe('SettingsAdmin', () => {
  it('shows ranges and maps an out-of-range 400 to translated text', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(json({ sessionsPerDay: 5, dialogTurns: 8, checkinDays: 3, mainLanguage: 'pl' }))
      .mockResolvedValueOnce(json({ code: 'invalid', message: 'raw' }, 400));
    vi.stubGlobal('fetch', fetchMock);
    wrap(<SettingsAdmin />);
    expect(await screen.findByText('Zakres: 1–20')).toBeTruthy();
    expect((screen.getByLabelText(new RegExp(aporiaPl.admin.dialogTurns)) as HTMLInputElement).value).toBe('8');
    fireEvent.click(screen.getByText('Zapisz'));
    await waitFor(() => expect(screen.getByRole('alert').textContent).toBe(aporiaPl.errors.invalid));
  });
});

describe('SettingsAdmin touch targets', () => {
  it('gives every number field 44 px and every range hint at least 14 px', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json({ sessionsPerDay: 5, dialogTurns: 8, checkinDays: 3, mainLanguage: 'pl' })));
    wrap(<SettingsAdmin />);
    await screen.findByText('Zakres: 1–20');
    const fields = screen.getAllByRole('spinbutton');
    expect(fields).toHaveLength(3);
    for (const f of fields) expect(f.className.split(' ')).toContain('min-h-11');
    for (const hint of screen.getAllByText(/^Zakres:/)) expect(hint.className.split(' ')).toContain('text-sm');
  });
});

describe('SettingsAdmin main language', () => {
  it('offers Język główny with polski and angielski, sends the choice and explains a 409 main-incomplete', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(json({ sessionsPerDay: 5, dialogTurns: 8, checkinDays: 3, mainLanguage: 'pl' }))
      .mockResolvedValueOnce(json({ code: 'main-incomplete', message: 'raw', ids: ['arcana-07', 'pojedynczy-wglad', 'manifest-2'], total: 3 }, 409));
    vi.stubGlobal('fetch', fetchMock);
    wrap(<SettingsAdmin />);
    const select = await screen.findByLabelText('Język główny') as HTMLSelectElement;
    expect(select.value).toBe('pl');
    expect([...select.options].map((o) => [o.value, o.textContent])).toEqual([['pl', 'polski'], ['en', 'angielski']]);
    expect(select.className).toMatch(/(^|\s)min-h-11(\s|$)/);
    fireEvent.change(select, { target: { value: 'en' } });
    fireEvent.click(screen.getByText('Zapisz'));
    await waitFor(() => expect(screen.getByRole('alert').textContent)
      .toBe('Tego języka nie można ustawić jako głównego. Najpierw uzupełnij w nim: arcana-07, pojedynczy-wglad, manifest-2.'));
    const [, init] = fetchMock.mock.calls[1] as [string, RequestInit];
    expect(JSON.parse(String(init.body))).toEqual({ sessionsPerDay: 5, dialogTurns: 8, checkinDays: 3, mainLanguage: 'en' });
  });
});

describe('SettingsAdmin main language in English', () => {
  afterEach(async () => { await i18n.changeLanguage('pl'); });
  it('names the first five incomplete items and how many more there are', async () => {
    await i18n.changeLanguage('en');
    vi.stubGlobal('fetch', vi.fn()
      .mockResolvedValueOnce(json({ sessionsPerDay: 5, dialogTurns: 8, checkinDays: 3, mainLanguage: 'pl' }))
      .mockResolvedValueOnce(json({ code: 'main-incomplete', message: 'raw', ids: ['arcana-01', 'arcana-02', 'arcana-03', 'arcana-04', 'arcana-05'], total: 25 }, 409)));
    wrap(<SettingsAdmin />);
    fireEvent.change(await screen.findByLabelText('Main language'), { target: { value: 'en' } });
    fireEvent.click(screen.getByText('Save'));
    await waitFor(() => expect(screen.getByRole('alert').textContent)
      .toBe('This language cannot become the main language yet. First complete it for: arcana-01, arcana-02, arcana-03, arcana-04, arcana-05 and 20 more.'));
  });
  it('falls back to the general message when the reply carries no ids', async () => {
    vi.stubGlobal('fetch', vi.fn()
      .mockResolvedValueOnce(json({ sessionsPerDay: 5, dialogTurns: 8, checkinDays: 3, mainLanguage: 'pl' }))
      .mockResolvedValueOnce(json({ code: 'main-incomplete', message: 'raw' }, 409)));
    wrap(<SettingsAdmin />);
    fireEvent.change(await screen.findByLabelText('Język główny'), { target: { value: 'en' } });
    fireEvent.click(screen.getByText('Zapisz'));
    await waitFor(() => expect(screen.getByRole('alert').textContent).toBe(aporiaPl.errors.mainIncomplete));
  });
});

describe('web entry', () => {
  it('exposes routes, admin routes and locales', async () => {
    expect(appWeb.adminRoutes.map((r) => r.path)).toEqual(['cards', 'rules', 'spreads', 'settings', 'stats']);
    expect((await appWeb.locales.en()).errors).toBeTruthy();
    expect(appWeb.welcomeNotice).toBeTruthy();
  });
});
