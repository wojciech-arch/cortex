import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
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

const list = {
  mainLanguage: 'pl',
  spreads: [{
    id: 4, slug: 'dwa-lustra', cardCount: 2, status: 'published', sort: 1, translations: { pl: 'complete', en: 'partial' },
    texts: {
      pl: { name: 'Dwa lustra', purpose: 'Spojrzenie z dwóch stron', positions: [{ label: 'Ja', meaning: 'Jak siebie widzę' }, { label: 'Ty', meaning: 'Jak widzi mnie świat' }] },
      en: { name: 'Two mirrors', purpose: '', positions: [{ label: 'Me', meaning: '' }, { label: '', meaning: '' }] },
    },
  }],
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const wrap = () => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><SpreadsAdmin /></QueryClientProvider>);

describe('SpreadsAdmin', () => {
  it('renders one form in one column with the main language first and the English state in the picker', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json(list)));
    wrap();
    expect(await screen.findByRole('heading', { name: 'Dwa lustra' })).toBeTruthy();
    expect(document.querySelectorAll('form')).toHaveLength(1);
    const picker = screen.getByLabelText('Tłumaczenie') as HTMLSelectElement;
    expect([...picker.options].map((o) => [o.value, o.textContent])).toEqual([['pl', 'polski (główny)'], ['en', 'angielski — częściowe']]);
    expect((screen.getByLabelText('Nazwa') as HTMLInputElement).value).toBe('Dwa lustra');
    expect(document.body.innerHTML).not.toMatch(/grid-cols-2/);
  });

  it('shows the Polish text above each field when EN is picked and saves every position to /texts/en', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(json(list)).mockResolvedValueOnce(new Response(null, { status: 204 })).mockResolvedValue(json(list));
    vi.stubGlobal('fetch', fetchMock);
    wrap();
    await screen.findByRole('heading', { name: 'Dwa lustra' });
    fireEvent.change(screen.getByLabelText('Tłumaczenie'), { target: { value: 'en' } });
    const source = screen.getAllByText('Jak widzi mnie świat').find((el) => el.tagName === 'P')!;
    expect(source.className).toMatch(/text-stone-600/);
    expect(screen.getAllByText('Dwa lustra').some((el) => el.tagName === 'P')).toBe(true);
    expect((screen.getByLabelText('Nazwa') as HTMLInputElement).value).toBe('Two mirrors');
    fireEvent.change(screen.getByLabelText('Znaczenie 2'), { target: { value: 'How the world sees me' } });
    fireEvent.click(screen.getByRole('button', { name: 'Zapisz' }));
    expect(await screen.findByText('Zapisano.')).toBeTruthy();
    const [url, init] = fetchMock.mock.calls[1] as [string, RequestInit];
    expect(url).toContain('/admin/spreads/4/texts/en');
    expect(init.method).toBe('PUT');
    expect(JSON.parse(String(init.body))).toEqual({
      name: 'Two mirrors', purpose: '',
      positions: [{ label: 'Me', meaning: '' }, { label: '', meaning: 'How the world sees me' }],
    });
  });

  it('shows the translated main-required error', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(json(list)).mockResolvedValueOnce(json({ code: 'main-required', message: 'raw' }, 400)).mockResolvedValue(json(list));
    vi.stubGlobal('fetch', fetchMock);
    wrap();
    await screen.findByRole('heading', { name: 'Dwa lustra' });
    fireEvent.click(screen.getByRole('button', { name: 'Zapisz' }));
    expect((await screen.findByRole('alert')).textContent).toBe(aporiaPl.errors.mainRequired);
  });
});
