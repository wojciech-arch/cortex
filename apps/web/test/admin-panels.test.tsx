import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { initI18n } from '@cortex/platform-i18n';
import { AiPanel } from '../src/admin/AiPanel';
import { MembersPanel } from '../src/admin/MembersPanel';
import { PromptsPanel } from '../src/admin/PromptsPanel';

beforeAll(async () => { await initI18n('pl'); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const wrap = (ui: JSX.Element) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>);

describe('MembersPanel', () => {
  it('asks for confirmation before removing a member', async () => {
    const fetchMock = vi.fn().mockImplementation(async (url: string, init?: RequestInit) => {
      if (url === '/api/me') return json({ user: { id: 'a', name: 'A', isSuperadmin: false, isAnonymous: false } });
      if (init?.method === 'DELETE') return new Response(null, { status: 204 });
      return json({ members: [{ userId: 'u1', name: 'Ola', isAnonymous: false, role: 'member' }], anonymousCount: 0 });
    });
    vi.stubGlobal('fetch', fetchMock);
    wrap(<MembersPanel slug="demo" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Usuń' }));
    expect(fetchMock.mock.calls.some((c) => (c[1] as RequestInit | undefined)?.method === 'DELETE')).toBe(false);
    fireEvent.click(await screen.findByRole('button', { name: 'Potwierdź usunięcie' }));
    await waitFor(() => expect(fetchMock.mock.calls.some((c) => (c[1] as RequestInit | undefined)?.method === 'DELETE')).toBe(true));
  });
});

const ai = { tasks: [{ task: 'chat', tier: 'fast', description: 'd', provider: 'ollama', modelId: 'm', source: 'override' }], budgetUsd: 5, spentUsd: 0, usage: [] };

describe('AiPanel', () => {
  it('shows a loading state, keeps an unknown current provider selectable and rejects blank model ids', async () => {
    const fetchMock = vi.fn().mockImplementation(async (_u: string, init?: RequestInit) => (init?.method === 'PUT' ? new Response(null, { status: 204 }) : json(ai)));
    vi.stubGlobal('fetch', fetchMock);
    wrap(<AiPanel slug="demo" />);
    expect(screen.getByLabelText('ładowanie')).toBeTruthy();
    const provider = await screen.findByLabelText('Dostawca') as HTMLSelectElement;
    expect(provider.value).toBe('ollama');
    fireEvent.change(screen.getByLabelText('Model'), { target: { value: '   ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Nadpisz' }));
    expect(fetchMock.mock.calls.some((c) => (c[1] as RequestInit | undefined)?.method === 'PUT')).toBe(false);
    fireEvent.change(screen.getByLabelText('Model'), { target: { value: ' gpt-x ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Nadpisz' }));
    await waitFor(() => {
      const put = fetchMock.mock.calls.find((c) => (c[1] as RequestInit | undefined)?.method === 'PUT');
      expect(JSON.parse((put![1] as RequestInit).body as string)).toMatchObject({ modelId: 'gpt-x' });
    });
  });

  it('confirms a saved budget and clears a stale error on the next success', async () => {
    let puts = 0;
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async (_u: string, init?: RequestInit) => {
      if (init?.method !== 'PUT') return json(ai);
      puts += 1;
      return puts === 1 ? json({ code: 'bad-request', message: 'x' }, 400) : new Response(null, { status: 204 });
    }));
    wrap(<AiPanel slug="demo" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Zapisz' }));
    await screen.findByRole('alert');
    fireEvent.click(screen.getByRole('button', { name: 'Zapisz' }));
    expect(await screen.findByText('Zapisano')).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

const prompts = { prompts: [{ key: 'a', versions: [{ version: 1, body: 'A body', createdAt: '2026-12-05T00:00:00Z', active: true }] }, { key: 'b', versions: [{ version: 1, body: 'B body', createdAt: '2026-12-05T00:00:00Z', active: true }] }] };

describe('PromptsPanel', () => {
  it('shows test results under the tested prompt only and clears them when a new test fails', async () => {
    let tests = 0;
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async (url: string) => {
      if (!url.endsWith('/test')) return json(prompts);
      tests += 1;
      return tests === 1 ? json({ results: [{ scenarioId: 's', title: 'Scenario', kind: 'ok', text: 'result text' }] }) : json({ code: 'bad-request', message: 'x' }, 400);
    }));
    wrap(<PromptsPanel slug="demo" />);
    expect(screen.getByLabelText('ładowanie')).toBeTruthy();
    const buttons = await screen.findAllByRole('button', { name: 'Testuj na scenariuszach' });
    fireEvent.click(buttons[0]!);
    const found = await screen.findByText('result text');
    expect(found.closest('[data-prompt]')?.getAttribute('data-prompt')).toBe('a');
    fireEvent.click(buttons[1]!);
    await screen.findByRole('alert');
    expect(screen.queryByText('result text')).toBeNull();
  });
});
