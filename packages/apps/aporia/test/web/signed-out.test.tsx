import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { addAppNamespace, initI18n } from '@cortex/platform-i18n';
import { aporiaPl } from '../../src/web/locales/pl';
import { aporiaEn } from '../../src/web/locales/en';
import { Journal } from '../../src/web/pages/Journal';
import { JournalEntry } from '../../src/web/pages/JournalEntry';
import { SessionPage } from '../../src/web/pages/SessionPage';
import { Start } from '../../src/web/pages/Start';

beforeAll(async () => {
  await initI18n('pl');
  await addAppNamespace('aporia', { pl: async () => aporiaPl, en: async () => aporiaEn }, 'pl');
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const mount = (path: string, route: string, element: JSX.Element) => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter initialEntries={[path]} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <Routes><Route path={route} element={element} /></Routes>
    </MemoryRouter>
  </QueryClientProvider>,
);

describe.each([
  ['/aporia/start', '/aporia/start', <Start />],
  ['/aporia/s/s1', '/aporia/s/:id', <SessionPage />],
  ['/aporia/journal', '/aporia/journal', <Journal />],
  ['/aporia/journal/s1', '/aporia/journal/:id', <JournalEntry />],
])('signed out on %s', (path, route, element) => {
  it('says so and offers the journal restore and the sign-in, with no form and no expired-session text', async () => {
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async () => new Response(JSON.stringify({ code: 'signed-out', message: 'RAW' }), { status: 401 })));
    mount(path, route, element);
    expect(await screen.findByText('Nie jesteś zalogowany.')).toBeTruthy();
    const returnTo = new URLSearchParams({ returnTo: path });
    expect(screen.getByRole('link', { name: 'Odzyskaj dostęp za pomocą frazy' }).getAttribute('href')).toBe(`/aporia/restore?${returnTo}`);
    expect(screen.getByRole('link', { name: 'Zaloguj się e-mailem i hasłem' }).getAttribute('href')).toBe(`/login?${returnTo}`);
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.queryByRole('button')).toBeNull();
    expect(document.body.textContent).not.toContain(aporiaPl.errors.signedOut);
    expect(document.body.textContent).not.toContain('RAW');
    for (const link of screen.getAllByRole('link')) expect(link.className).toMatch(/(^|\s)min-h-11(\s|$)/);
  });
});
