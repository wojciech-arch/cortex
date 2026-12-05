import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { initI18n, addAppNamespace } from '@cortex/platform-i18n';
import { aporiaPl } from '../../src/web/locales/pl';
import { aporiaEn } from '../../src/web/locales/en';
import { RulesAdmin } from '../../src/web/admin/RulesAdmin';
import appWeb from '../../src/web/index';

beforeAll(async () => {
  await initI18n('pl');
  await addAppNamespace('aporia', { pl: async () => aporiaPl, en: async () => aporiaEn }, 'pl');
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const rule = (kind: 'principle' | 'manifest', position: number, over: Record<string, unknown> = {}) => ({
  id: `${kind}-${position}`, kind, position, title: `${kind} ${position} tytuł`, body: `${kind} ${position} treść`, updatedAt: null, updatedBy: null, updatedByName: null, ...over,
});
const data = {
  safeguards: ['Zabezpieczenie pierwsze.', 'Zabezpieczenie drugie.', 'Zabezpieczenie trzecie.', 'Cztery.', 'Pięć.', 'Sześć.'],
  rules: [
    ...[1, 2, 3, 4, 5, 6, 7].map((n) => rule('principle', n)),
    rule('manifest', 1, { updatedAt: '2026-12-04T09:30:00.000Z', updatedBy: 'admin-7', updatedByName: 'Anna Admin' }),
    rule('manifest', 2, { updatedAt: '2026-12-03T08:00:00.000Z', updatedBy: null, updatedByName: null }), rule('manifest', 3),
  ],
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const wrap = () => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><RulesAdmin /></QueryClientProvider>);

describe('RulesAdmin', () => {
  it('shows the safeguards read-only, with no input or textarea in the locked section', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json(data)));
    wrap();
    const locked = await screen.findByRole('region', { name: 'Zabezpieczenia — wbudowane, tylko do odczytu' });
    for (const s of data.safeguards) expect(within(locked).getByText(s)).toBeTruthy();
    expect(within(locked).getByText('Te zasady są zapisane w kodzie i zawsze poprzedzają zasady poniżej.')).toBeTruthy();
    expect(locked.querySelectorAll('input, textarea, button')).toHaveLength(0);
  });

  it('groups the editable rules under their counted headings', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json(data)));
    wrap();
    expect(await screen.findByRole('heading', { name: 'Zasady działania (7)' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Manifest (3)' })).toBeTruthy();
    expect(screen.getAllByRole('button', { name: 'Zapisz' })).toHaveLength(10);
  });

  it("shows when a rule was last changed and the editor's name, never their id, and only for edited rules", async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json(data)));
    wrap();
    const form = await screen.findByRole('form', { name: 'Manifest 1' });
    expect(within(form).getByText(/^Ostatnia zmiana: .*2026.* · Anna Admin$/)).toBeTruthy();
    expect(screen.queryByText(/admin-7/)).toBeNull();
    expect(screen.getAllByText(/Ostatnia zmiana/)).toHaveLength(2);
  });

  it('shows "(usunięty użytkownik)" when the editor was deleted', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json(data)));
    wrap();
    const form = await screen.findByRole('form', { name: 'Manifest 2' });
    expect(within(form).getByText(/^Ostatnia zmiana: .*2026.* · \(usunięty użytkownik\)$/)).toBeTruthy();
  });

  it('shows the server text after a save and its refetch, not the stale typed value', async () => {
    const fromServer = rule('principle', 2, { title: 'Tytuł z serwera.', body: 'Treść z serwera.', updatedAt: '2026-12-05T10:00:00.000Z', updatedBy: 'a2', updatedByName: 'Bogdan' });
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(json(data))
      .mockResolvedValueOnce(json(fromServer))
      .mockResolvedValue(json({ ...data, rules: data.rules.map((r) => (r.id === 'principle-2' ? fromServer : r)) }));
    vi.stubGlobal('fetch', fetchMock);
    wrap();
    const form = await screen.findByRole('form', { name: 'Zasada 2' });
    fireEvent.change(within(form).getByLabelText('Tytuł'), { target: { value: 'Mój tytuł.' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Zapisz' }));
    expect(await within(form).findByText('Zapisano.')).toBeTruthy();
    expect((within(form).getByLabelText('Tytuł') as HTMLInputElement).value).toBe('Tytuł z serwera.');
    expect((within(form).getByLabelText('Treść') as HTMLTextAreaElement).value).toBe('Treść z serwera.');
    expect(within(form).getByText(/· Bogdan$/)).toBeTruthy();
  });

  it('saves an edited principle with a PUT and confirms with "Zapisano."', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(json(data))
      .mockResolvedValueOnce(json(rule('principle', 3, { title: 'Nowy tytuł.', body: 'Nowa treść.', updatedAt: '2026-12-05T10:00:00.000Z', updatedBy: 'a1', updatedByName: 'a1' })))
      .mockResolvedValue(json(data));
    vi.stubGlobal('fetch', fetchMock);
    wrap();
    const form = await screen.findByRole('form', { name: 'Zasada 3' });
    fireEvent.change(within(form).getByLabelText('Tytuł'), { target: { value: 'Nowy tytuł.' } });
    fireEvent.change(within(form).getByLabelText('Treść'), { target: { value: 'Nowa treść.' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Zapisz' }));
    expect(await within(form).findByText('Zapisano.')).toBeTruthy();
    const [url, init] = fetchMock.mock.calls[1] as [string, RequestInit];
    expect(url).toContain('/admin/rules/principle-3');
    expect(init.method).toBe('PUT');
    expect(JSON.parse(String(init.body))).toEqual({ title: 'Nowy tytuł.', body: 'Nowa treść.' });
  });

  it('shows a server error next to the rule that failed', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(json(data))
      .mockResolvedValueOnce(json({ code: 'not-found', message: 'Rule not found. Reload the rules list.' }, 404));
    vi.stubGlobal('fetch', fetchMock);
    wrap();
    const form = await screen.findByRole('form', { name: 'Zasada 1' });
    fireEvent.click(within(form).getByRole('button', { name: 'Zapisz' }));
    expect((await within(form).findByRole('alert')).textContent).toBe(aporiaPl.errors.notFound);
  });

  it('is phone-first at 375 px: single column, 44 px touch targets and 16 px text', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json(data)));
    wrap();
    const form = await screen.findByRole('form', { name: 'Zasada 1' });
    for (const el of [within(form).getByLabelText('Tytuł'), within(form).getByLabelText('Treść'), within(form).getByRole('button', { name: 'Zapisz' })]) {
      expect(el.className).toMatch(/(^|\s)min-h-11(\s|$)/);
      expect(el.className).toMatch(/(^|\s)text-base(\s|$)/);
    }
    expect(within(form).getByLabelText('Tytuł').className).toMatch(/(^|\s)w-full(\s|$)/);
    expect(within(form).getByRole('button', { name: 'Zapisz' }).className).toMatch(/(^|\s)w-full(\s|$)/);
    expect(document.body.innerHTML).not.toMatch(/\b(grid-cols-[2-9]|w-\[\d{3,}px\]|min-w-\[\d{3,}px\])/);
  });

  it('is registered as the "Zasady" admin tab right after "Karty"', () => {
    expect(appWeb.adminRoutes.map((r) => r.path)).toEqual(['cards', 'rules', 'spreads', 'settings', 'stats']);
    expect(appWeb.adminRoutes[1]!.label).toEqual({ pl: 'Zasady', en: 'Rules' });
  });
});
