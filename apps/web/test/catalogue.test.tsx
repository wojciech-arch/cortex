import { afterEach, describe, expect, it, vi, beforeAll } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { initI18n } from '@cortex/platform-i18n';
import { Catalogue } from '../src/pages/Catalogue';

beforeAll(async () => { await initI18n('pl'); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const renderCatalogue = () => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}><Catalogue /></MemoryRouter>
  </QueryClientProvider>,
);

describe('Catalogue', () => {
  it('renders a tile per app the user belongs to, linking to its slug', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({
      apps: [{ slug: 'aporia', name: { pl: 'Aporia', en: 'Aporia' }, description: { pl: 'Talia', en: 'Deck' }, icon: '/aporia/icon.svg', access: 'link-phrase', role: 'member' }],
    }), { status: 200 })));
    renderCatalogue();
    const link = await screen.findByRole('link', { name: /Aporia/ });
    expect(link.getAttribute('href')).toBe('/aporia');
  });

  it('shows localized text, never the server message, when loading fails', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ code: 'server-error', message: 'db exploded at /srv/x' }), { status: 500 })));
    renderCatalogue();
    expect(await screen.findByText(/Coś poszło nie tak/)).toBeTruthy();
    expect(screen.queryByText(/db exploded/)).toBeNull();
  });
});
