import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { initI18n, addAppNamespace } from '@cortex/platform-i18n';
import { aporiaPl } from '../../src/web/locales/pl';
import { aporiaEn } from '../../src/web/locales/en';
import { CardsAdmin } from '../../src/web/admin/CardsAdmin';
import { SettingsAdmin } from '../../src/web/admin/SettingsAdmin';
import appWeb from '../../src/web/index';

beforeAll(async () => {
  await initI18n('pl');
  await addAppNamespace('aporia', { pl: async () => aporiaPl, en: async () => aporiaEn }, 'pl');
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const konstrukcja = { name: 'KONSTRUKCJA', subtitle: 'Porządek i nieprzewidywalność', archetype: 'Architekt', essence: 'e', potential: 'p', shadow: 's', question: 'q', move: 'm', authorNotes: 'Lazarus i Folkman' };
const list = {
  progress: { arcana: { published: 21, target: 22 }, axioms: { published: 3, target: 3 } },
  cards: [
    { id: 'arcana-01', group: 'arcana', number: 1, status: 'published', texts: { pl: konstrukcja } },
    { id: 'architekt', group: 'major', number: null, status: 'retired', texts: { pl: { ...konstrukcja, name: 'Architekt', archetype: null, essence: null, authorNotes: null } } },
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

  it('edits the archetype and author notes, and sends blank optional fields as null', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(json(list)).mockResolvedValueOnce(json(list.cards[0])).mockResolvedValue(json(list));
    vi.stubGlobal('fetch', fetchMock);
    wrap(<CardsAdmin />);
    fireEvent.click(await screen.findByText('KONSTRUKCJA'));
    expect((screen.getAllByLabelText('Archetyp (tylko admin)')[0] as HTMLInputElement).value).toBe('Architekt');
    expect((screen.getAllByLabelText('Zaplecze autorskie (tylko admin)')[0] as HTMLTextAreaElement).value).toBe('Lazarus i Folkman');
    fireEvent.change(screen.getAllByLabelText('Cień')[0]!, { target: { value: '' } });
    fireEvent.click(screen.getByText('Zapisz'));
    expect(await screen.findByText('Zapisano.')).toBeTruthy();
    const [url, init] = fetchMock.mock.calls[1] as [string, RequestInit];
    expect(url).toContain('/admin/cards/arcana-01');
    expect(JSON.parse(String(init.body))).toEqual({ group: 'arcana', number: 1, texts: { pl: { ...konstrukcja, shadow: null } } });
  });

  it('blocks a partially filled language client-side without calling the server', async () => {
    const fetchMock = vi.fn().mockResolvedValue(json(list));
    vi.stubGlobal('fetch', fetchMock);
    wrap(<CardsAdmin />);
    fireEvent.click(await screen.findByText('Nowa karta'));
    fireEvent.change(screen.getByLabelText('Identyfikator'), { target: { value: 'maska' } });
    fireEvent.change(screen.getAllByLabelText('Nazwa (słowo kluczowe)')[0]!, { target: { value: 'MASKA' } });
    fireEvent.click(screen.getByText('Zapisz'));
    expect((await screen.findByRole('alert')).textContent).toContain('nazwę, podtytuł i pytanie');
    expect(fetchMock).toHaveBeenCalledTimes(1);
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
      .mockResolvedValueOnce(json({ code: 'main-incomplete', message: 'raw' }, 409));
    vi.stubGlobal('fetch', fetchMock);
    wrap(<SettingsAdmin />);
    const select = await screen.findByLabelText('Język główny') as HTMLSelectElement;
    expect(select.value).toBe('pl');
    expect([...select.options].map((o) => [o.value, o.textContent])).toEqual([['pl', 'polski'], ['en', 'angielski']]);
    expect(select.className).toMatch(/(^|\s)min-h-11(\s|$)/);
    fireEvent.change(select, { target: { value: 'en' } });
    fireEvent.click(screen.getByText('Zapisz'));
    await waitFor(() => expect(screen.getByRole('alert').textContent).toBe(aporiaPl.errors.mainIncomplete));
    const [, init] = fetchMock.mock.calls[1] as [string, RequestInit];
    expect(JSON.parse(String(init.body))).toEqual({ sessionsPerDay: 5, dialogTurns: 8, checkinDays: 3, mainLanguage: 'en' });
  });
});

describe('web entry', () => {
  it('exposes routes, admin routes and locales', async () => {
    expect(appWeb.adminRoutes.map((r) => r.path)).toEqual(['cards', 'rules', 'spreads', 'settings', 'stats']);
    expect((await appWeb.locales.en()).errors).toBeTruthy();
    expect(appWeb.welcomeNotice).toBeTruthy();
  });
});
