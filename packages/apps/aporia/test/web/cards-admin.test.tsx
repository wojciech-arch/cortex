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

const six = { name: 'Architekt', subtitle: 'Konstrukcja', potential: 'p', shadow: 's', question: 'q', move: 'm' };
const list = { major: { published: 4, target: 22 }, cards: [{ id: 'architekt', group: 'major', number: null, status: 'published', texts: { pl: six } }] };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const wrap = (ui: React.ReactElement) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>);

describe('CardsAdmin', () => {
  it('shows Major Arcana progress and lists cards with their languages', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json(list)));
    wrap(<CardsAdmin />);
    expect(await screen.findByText('Wielkie Arkana: 4 / 22 opublikowanych')).toBeTruthy();
    expect(screen.getByText('Architekt')).toBeTruthy();
    expect(screen.getByText('pl')).toBeTruthy();
  });

  it('blocks a partially filled language client-side without calling the server', async () => {
    const fetchMock = vi.fn().mockResolvedValue(json(list));
    vi.stubGlobal('fetch', fetchMock);
    wrap(<CardsAdmin />);
    fireEvent.click(await screen.findByText('Nowa karta'));
    fireEvent.change(screen.getByLabelText('Identyfikator'), { target: { value: 'maska' } });
    fireEvent.change(screen.getAllByLabelText('Nazwa')[0]!, { target: { value: 'Maska' } });
    fireEvent.click(screen.getByText('Zapisz'));
    expect((await screen.findByRole('alert')).textContent).toContain('wszystkie sześć pól');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('shows the translated precondition when publishing is refused', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(json(list))
      .mockResolvedValueOnce(json({ code: 'precondition', message: 'raw server text' }, 409))
      .mockResolvedValue(json(list));
    vi.stubGlobal('fetch', fetchMock);
    wrap(<CardsAdmin />);
    fireEvent.click(await screen.findByText('Wycofaj'));
    await waitFor(() => expect(screen.getByRole('alert').textContent).toBe(aporiaPl.errors.precondition));
    expect(document.body.textContent).not.toContain('raw server text');
  });
});

describe('SettingsAdmin', () => {
  it('shows ranges and maps an out-of-range 400 to translated text', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(json({ sessionsPerDay: 5, turnsPerCard: 6, checkinDays: 3 }))
      .mockResolvedValueOnce(json({ code: 'invalid', message: 'raw' }, 400));
    vi.stubGlobal('fetch', fetchMock);
    wrap(<SettingsAdmin />);
    expect(await screen.findByText('Zakres: 1–10')).toBeTruthy();
    fireEvent.click(screen.getByText('Zapisz'));
    await waitFor(() => expect(screen.getByRole('alert').textContent).toBe(aporiaPl.errors.invalid));
  });
});

describe('web entry', () => {
  it('exposes routes, admin routes and locales', async () => {
    expect(appWeb.adminRoutes.map((r) => r.path)).toEqual(['cards', 'spreads', 'settings', 'stats']);
    expect((await appWeb.locales.en()).errors).toBeTruthy();
    expect(appWeb.welcomeNotice).toBeTruthy();
  });
});
