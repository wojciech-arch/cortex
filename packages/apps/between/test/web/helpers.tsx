import { beforeAll, vi } from 'vitest';
import { render } from '@testing-library/react';
import type { ReactElement } from 'react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { initI18n, addAppNamespace } from '@cortex/platform-i18n';
import { betweenPl } from '../../src/web/locales/pl';
import { betweenEn } from '../../src/web/locales/en';
import type { DiscussionView, RoundView, TranscriptMessage } from '../../src/web/api';

export function setupI18n(): void {
  beforeAll(async () => {
    await initI18n('pl');
    await addAppNamespace('between', { pl: async () => betweenPl, en: async () => betweenEn }, 'pl');
  });
}

export const NOW = '2026-12-07T10:00:00.000Z';
export const msg = (id: number, side: 'a' | 'b', role: 'user' | 'assistant', text: string, closer = false): TranscriptMessage => ({ id, side, role, text, createdAt: NOW, closer });
export const round = (over: Partial<RoundView> = {}): RoundView => ({ id: 'r1', n: 1, state: 'active', story: null, storyFailed: false, messages: [], ...over });
export const view = (over: Partial<DiscussionView> = {}): DiscussionView => ({
  id: 'd1', topic: 'Zmywanie naczyń', side: 'a', state: 'active', blocked: false, disclosedBySelf: false,
  mine: 'talking', theirs: 'talking', closingAsked: false, rounds: [round()], isCreator: true,
  closeness: { percent: null, canBringCloser: false }, ...over,
});

export const json = (body: unknown, status = 200): Response => new Response(JSON.stringify(body), { status });
export const noContent = (): Response => new Response(null, { status: 204 });

type Handler = (body: unknown) => Response | Promise<Response>;
export interface FetchSpy { mock: ReturnType<typeof vi.fn>; calls(): string[]; bodies(key: string): unknown[] }

/** Routes are keyed "METHOD /path" relative to /api/a/between; an unknown route answers 404 so a stray call fails loudly. */
export function stubFetch(routes: Record<string, Handler>): FetchSpy {
  const mock = vi.fn().mockImplementation(async (url: string, init?: RequestInit) => {
    const key = `${init?.method ?? 'GET'} ${String(url).replace('/api/a/between', '')}`;
    const handler = routes[key];
    if (!handler) return json({ code: 'not-found', message: `unrouted ${key}` }, 404);
    return handler(init?.body ? (JSON.parse(String(init.body)) as unknown) : undefined);
  });
  vi.stubGlobal('fetch', mock);
  const key = (c: unknown[]) => `${(c[1] as RequestInit | undefined)?.method ?? 'GET'} ${String(c[0]).replace('/api/a/between', '')}`;
  return {
    mock,
    calls: () => mock.mock.calls.map(key),
    bodies: (k) => mock.mock.calls.filter((c) => key(c) === k).map((c) => JSON.parse(String((c[1] as RequestInit).body)) as unknown),
  };
}

export function LocationProbe() {
  const loc = useLocation();
  return <p data-testid="loc">{`${loc.pathname}|${loc.hash}`}</p>;
}

export function mount(element: ReactElement, opts: { path?: string; route?: string } = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[opts.path ?? '/']} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <LocationProbe />
        <Routes>
          <Route path={opts.route ?? '*'} element={element} />
          <Route path="*" element={<p>elsewhere</p>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}
