import { afterEach, describe, expect, it, vi, beforeAll } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { initI18n } from '@cortex/platform-i18n';
import { Catalogue, isAppAdmin } from '../src/pages/Catalogue';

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

  it.each([['admin', true], ['owner', true], ['member', false]])('shows the admin link for role %s: %s', async (role, shown) => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({
      apps: [{ slug: 'aporia', name: { pl: 'Aporia', en: 'Aporia' }, description: { pl: 'Talia', en: 'Deck' }, icon: '/aporia/icon.svg', access: 'link-phrase', role }],
    }), { status: 200 })));
    renderCatalogue();
    await screen.findByRole('link', { name: /Aporia/ });
    const admin = screen.queryByRole('link', { name: 'Administracja' });
    expect(Boolean(admin)).toBe(shown);
    if (admin) {
      expect(admin.getAttribute('href')).toBe('/aporia/admin');
      expect(admin.className).toMatch(/\bmin-h-11\b/);
      expect(admin.className).toMatch(/\bmin-w-11\b/);
    }
  });

  it('isAppAdmin accepts only owner and admin', () => {
    expect([isAppAdmin('owner'), isAppAdmin('admin'), isAppAdmin('member'), isAppAdmin(null), isAppAdmin(undefined)]).toEqual([true, true, false, false, false]);
  });

  it('shows localized text, never the server message, when loading fails', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ code: 'server-error', message: 'db exploded at /srv/x' }), { status: 500 })));
    renderCatalogue();
    expect(await screen.findByText(/Coś poszło nie tak/)).toBeTruthy();
    expect(screen.queryByText(/db exploded/)).toBeNull();
  });
});
