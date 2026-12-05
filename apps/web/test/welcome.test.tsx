import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { initI18n } from '@cortex/platform-i18n';
import { Welcome } from '../src/pages/Welcome';

beforeAll(async () => { await initI18n('pl'); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const memoryStorage = () => {
  const data = new Map<string, string>();
  return { data, getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v), removeItem: (k: string) => void data.delete(k) };
};

const renderWelcome = () => render(
  <QueryClientProvider client={new QueryClient()}>
    <MemoryRouter initialEntries={['/demo/welcome?t=tok']} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <Routes><Route path="/:slug/welcome" element={<Welcome apps={{}} />} /></Routes>
    </MemoryRouter>
  </QueryClientProvider>,
);

describe('Welcome', () => {
  it('shows the phrase once and keeps it out of web storage and the console', async () => {
    const local = memoryStorage();
    const session = memoryStorage();
    vi.stubGlobal('localStorage', local);
    vi.stubGlobal('sessionStorage', session);
    const log = vi.spyOn(console, 'log');
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ phrase: 'alfa-beta-gamma-delta-omega' }), { status: 200 })));
    renderWelcome();
    expect(await screen.findByText('alfa · beta · gamma · delta · omega')).toBeTruthy();
    expect(JSON.stringify([...local.data])).not.toContain('omega');
    expect(JSON.stringify([...session.data])).not.toContain('omega');
    expect(log).not.toHaveBeenCalled();
  });

  it('shows localized text for an expired link, not the server message', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ code: 'link-expired', message: 'SERVER TEXT' }), { status: 400 })));
    renderWelcome();
    expect(await screen.findByText(/Ten link nie działa/)).toBeTruthy();
    expect(screen.queryByText(/SERVER TEXT/)).toBeNull();
  });
});
