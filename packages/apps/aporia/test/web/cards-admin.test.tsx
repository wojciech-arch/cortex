import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { initI18n, addAppNamespace } from '@cortex/platform-i18n';
import { aporiaPl } from '../../src/web/locales/pl';
import { aporiaEn } from '../../src/web/locales/en';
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
const list = {
  mainLanguage: 'pl',
  progress: { arcana: { published: 21, target: 22 }, axioms: { published: 3, target: 3 } },
  cards: [
    { id: 'arcana-01', group: 'arcana', number: 1, status: 'published', texts: { pl: konstrukcja }, translations: { pl: 'complete', en: 'missing' } },
    { id: 'architekt', group: 'major', number: null, status: 'retired', texts: { pl: { ...konstrukcja, name: 'Architekt', archetype: null, essence: null, authorNotes: null } }, translations: { pl: 'complete', en: 'missing' } },
  ],
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const wrap = (ui: React.ReactElement) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>);

describe('CardsAdmin', () => {
  it('shows arcana and axiom progress and lists cards with their languages and status', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json(list)));
    wrap(<CardsAdmin />);
    expect(await screen.findByText('Arcana: 21 / 22, Aksjomaty: 3 / 3')).toBeTruthy();
    expect(screen.getByText('KONSTRUKCJA')).toBeTruthy();
    expect(screen.getAllByText('pl')).toHaveLength(2);
    expect(screen.getByText('archiwalna')).toBeTruthy();
  });

  it('offers no publish toggle on a retired row', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json(list)));
    wrap(<CardsAdmin />);
    const retiredRow = (await screen.findByText('archiwalna')).closest('tr')!;
    expect(retiredRow.querySelectorAll('button')).toHaveLength(1);
    expect(screen.queryByText('Opublikuj')).toBeNull();
    expect(screen.getAllByText('Wycofaj')).toHaveLength(1);
  });

  it('edits the archetype and author notes in the main language, and sends blank optional fields as null', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(json(list)).mockResolvedValueOnce(json(list.cards[0])).mockResolvedValue(json(list));
    vi.stubGlobal('fetch', fetchMock);
    wrap(<CardsAdmin />);
    fireEvent.click(await screen.findByText('KONSTRUKCJA'));
    expect((screen.getByLabelText('Archetyp (tylko admin)') as HTMLInputElement).value).toBe('Architekt');
    expect((screen.getByLabelText('Zaplecze autorskie (tylko admin)') as HTMLTextAreaElement).value).toBe('Lazarus i Folkman');
    fireEvent.change(screen.getByLabelText('Cień'), { target: { value: '' } });
    fireEvent.click(screen.getByText('Zapisz'));
    expect(await screen.findByText('Zapisano.')).toBeTruthy();
    const [url, init] = fetchMock.mock.calls[1] as [string, RequestInit];
    expect(url).toContain('/admin/cards/arcana-01');
    expect(url).not.toContain('/texts/');
    expect(JSON.parse(String(init.body))).toEqual({ group: 'arcana', number: 1, texts: { pl: { ...konstrukcja, shadow: null } } });
  });

  it('renders one form, one column and a picker listing the main language first and English as missing', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json(list)));
    wrap(<CardsAdmin />);
    fireEvent.click(await screen.findByText('KONSTRUKCJA'));
    expect(document.querySelectorAll('form')).toHaveLength(1);
    const picker = screen.getByLabelText('Tłumaczenie') as HTMLSelectElement;
    expect([...picker.options].map((o) => [o.value, o.textContent])).toEqual([['pl', 'polski (główny)'], ['en', 'angielski — brak']]);
    expect(screen.getAllByLabelText('Nazwa (słowo kluczowe)')).toHaveLength(1);
    expect(document.body.innerHTML).not.toMatch(/grid-cols-2/);
  });

  it('shows the Polish text above each field when EN is picked and saves to /texts/en', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(json(list)).mockResolvedValueOnce(new Response(null, { status: 204 })).mockResolvedValue(json(list));
    vi.stubGlobal('fetch', fetchMock);
    wrap(<CardsAdmin />);
    fireEvent.click(await screen.findByText('KONSTRUKCJA'));
    fireEvent.change(screen.getByLabelText('Tłumaczenie'), { target: { value: 'en' } });
    const source = screen.getAllByText('KONSTRUKCJA').find((el) => el.tagName === 'P')!;
    expect(source.className).toMatch(/text-stone-600/);
    expect(screen.queryByLabelText('Identyfikator')).toBeNull();
    expect((screen.getByLabelText('Nazwa (słowo kluczowe)') as HTMLInputElement).value).toBe('');
    expect(screen.getByLabelText('Nazwa (słowo kluczowe)').getAttribute('aria-describedby')).toBe(source.id);
    fireEvent.change(screen.getByLabelText('Nazwa (słowo kluczowe)'), { target: { value: 'CONSTRUCTION' } });
    fireEvent.click(screen.getByText('Zapisz'));
    expect(await screen.findByText('Zapisano.')).toBeTruthy();
    const [url, init] = fetchMock.mock.calls[1] as [string, RequestInit];
    expect(url).toContain('/admin/cards/arcana-01/texts/en');
    expect(init.method).toBe('PUT');
    expect(JSON.parse(String(init.body))).toMatchObject({ name: 'CONSTRUCTION', subtitle: '', essence: null });
  });

  it('shows the translated main-required error from the server', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(json(list)).mockResolvedValueOnce(json({ code: 'main-required', message: 'raw' }, 400)).mockResolvedValue(json(list));
    vi.stubGlobal('fetch', fetchMock);
    wrap(<CardsAdmin />);
    fireEvent.click(await screen.findByText('KONSTRUKCJA'));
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
