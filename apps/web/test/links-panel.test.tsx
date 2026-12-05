import { afterEach, describe, expect, it, vi, beforeAll } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { initI18n } from '@cortex/platform-i18n';
import { LinksPanel } from '../src/admin/LinksPanel';

beforeAll(async () => { await initI18n('pl'); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const client = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });

describe('LinksPanel', () => {
  it('creates a link and shows its URL once with a copy warning', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(json({ links: [] }))
      .mockResolvedValueOnce(json({ id: 'l1', url: 'https://x/aporia/welcome#t=abc' }, 201))
      .mockResolvedValue(json({ links: [{ id: 'l1', label: 'beta', maxUses: 30, uses: 0, expiresAt: null, revokedAt: null, createdAt: '2026-12-05T00:00:00Z' }] }));
    vi.stubGlobal('fetch', fetchMock);
    render(<QueryClientProvider client={client()}><LinksPanel slug="aporia" /></QueryClientProvider>);
    fireEvent.change(await screen.findByLabelText('Etykieta'), { target: { value: 'beta' } });
    fireEvent.change(screen.getByLabelText('Maks. użyć'), { target: { value: '30' } });
    fireEvent.click(screen.getByRole('button', { name: 'Utwórz link' }));
    expect(await screen.findByText('https://x/aporia/welcome#t=abc')).toBeTruthy();
    expect(screen.getByText(/nie pokażemy go ponownie/)).toBeTruthy();
    expect(JSON.parse(fetchMock.mock.calls[1]![1].body as string)).toEqual({ label: 'beta', maxUses: 30, expiresAt: null });
  });

  it('shows localized copy, not the server message, when creation fails', async () => {
    vi.stubGlobal('fetch', vi.fn()
      .mockResolvedValueOnce(json({ links: [] }))
      .mockResolvedValueOnce(json({ code: 'bad-request', message: 'SERVER-DETAIL' }, 400)));
    render(<QueryClientProvider client={client()}><LinksPanel slug="aporia" /></QueryClientProvider>);
    fireEvent.change(await screen.findByLabelText('Etykieta'), { target: { value: 'beta' } });
    fireEvent.click(screen.getByRole('button', { name: 'Utwórz link' }));
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).not.toContain('SERVER-DETAIL');
    expect(alert.textContent).toContain('Sprawdź');
  });

  it('sets the expiry to the end of the chosen local day and blocks past dates', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(json({ links: [] }))
      .mockResolvedValueOnce(json({ id: 'l1', url: 'https://x/u' }, 201))
      .mockImplementation(async () => json({ links: [] }));
    vi.stubGlobal('fetch', fetchMock);
    render(<QueryClientProvider client={client()}><LinksPanel slug="aporia" /></QueryClientProvider>);
    const date = await screen.findByLabelText('Wygasa');
    expect(date.getAttribute('min')).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    fireEvent.change(await screen.findByLabelText('Etykieta'), { target: { value: 'beta' } });
    fireEvent.change(date, { target: { value: '2030-06-15' } });
    fireEvent.click(screen.getByRole('button', { name: 'Utwórz link' }));
    await screen.findByText('https://x/u');
    const sent = JSON.parse(fetchMock.mock.calls[1]![1].body as string) as { expiresAt: string };
    expect(new Date(sent.expiresAt).getTime()).toBe(new Date(2030, 5, 15, 23, 59, 59, 999).getTime());
  });

  it('clears a stale create error when the next create succeeds', async () => {
    vi.stubGlobal('fetch', vi.fn()
      .mockResolvedValueOnce(json({ links: [] }))
      .mockResolvedValueOnce(json({ code: 'bad-request', message: 'x' }, 400))
      .mockResolvedValueOnce(json({ id: 'l1', url: 'https://x/ok' }, 201))
      .mockImplementation(async () => json({ links: [] })));
    render(<QueryClientProvider client={client()}><LinksPanel slug="aporia" /></QueryClientProvider>);
    fireEvent.change(await screen.findByLabelText('Etykieta'), { target: { value: 'a' } });
    fireEvent.click(screen.getByRole('button', { name: 'Utwórz link' }));
    await screen.findByRole('alert');
    fireEvent.click(screen.getByRole('button', { name: 'Utwórz link' }));
    await screen.findByText('https://x/ok');
    expect(screen.queryByRole('alert')).toBeNull();
  });
});
