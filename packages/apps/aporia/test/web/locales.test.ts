import { createElement } from 'react';
import { afterEach, beforeAll, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { addAppNamespace, initI18n } from '@cortex/platform-i18n';
import { CardsAdmin } from '../../src/web/admin/CardsAdmin';
import { aporiaPl } from '../../src/web/locales/pl';
import { aporiaEn } from '../../src/web/locales/en';
import { meta } from '../../src/meta';

const keys = (o: object, p = ''): string[] =>
  Object.entries(o).flatMap(([k, v]) => (typeof v === 'object' && v !== null ? keys(v, `${p}${k}.`) : [`${p}${k}`]));

beforeAll(async () => {
  await initI18n('pl');
  await addAppNamespace('aporia', { pl: async () => aporiaPl, en: async () => aporiaEn }, 'pl');
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it('pl and en have identical keys', () => {
  expect(keys(aporiaEn).sort()).toEqual(keys(aporiaPl).sort());
});

it('names every AI task of the app meta in both languages, for the platform AI panel', () => {
  for (const task of Object.keys(meta.aiTasks)) {
    for (const locale of [aporiaPl, aporiaEn]) {
      const texts: Record<string, { label: string; description: string } | undefined> = locale.aiTasks;
      expect(texts[task]?.label).toBeTruthy();
      expect(texts[task]?.description).toBeTruthy();
    }
  }
});

it('has every admin label in both languages and none of them is empty', () => {
  const admin = (o: typeof aporiaPl | typeof aporiaEn) => keys(o.admin);
  expect(admin(aporiaEn).sort()).toEqual(admin(aporiaPl).sort());
  for (const k of ['name', 'purpose', 'label', 'labelN', 'meaning', 'meaningN', 'fields', 'rules']) expect(aporiaPl.admin).toHaveProperty(k);
});

it('renders the card form in Polish with no English field labels', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({
    progress: { arcana: { published: 0, target: 22 }, axioms: { published: 0, target: 3 } }, cards: [],
  }), { status: 200 })));
  render(createElement(QueryClientProvider, { client: new QueryClient() }, createElement(CardsAdmin)));
  fireEvent.click(await screen.findByRole('button', { name: 'Dodaj kartę' }));
  expect(screen.getAllByText(/Nazwa/).length).toBeGreaterThan(0);
  for (const english of [/^Name\b/, /^Purpose\b/, /^Label\b/, /^Subtitle\b/, /^Essence\b/]) expect(screen.queryByText(english)).toBeNull();
});
