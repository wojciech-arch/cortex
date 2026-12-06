import { afterEach, describe, expect, it, vi, beforeAll } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { initI18n } from '@cortex/platform-i18n';
import { LinksPanel } from '../src/admin/LinksPanel';

beforeAll(async () => { await initI18n('pl'); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const readBlob = (blob: Blob) => new Promise<string>((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(String(reader.result));
  reader.onerror = () => reject(reader.error);
  reader.readAsText(blob);
});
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
    expect(screen.getByText(/później z listy/)).toBeTruthy();
    expect(screen.queryByText(/nie pokażemy/)).toBeNull();
    expect(JSON.parse(fetchMock.mock.calls[1]![1].body as string)).toEqual({ label: 'beta', maxUses: 30, expiresAt: null });
  });

  it('keeps the create form at 44 px: every field and the button', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json({ links: [] })));
    render(<QueryClientProvider client={client()}><LinksPanel slug="aporia" /></QueryClientProvider>);
    const fields = [await screen.findByLabelText('Etykieta'), screen.getByLabelText('Maks. użyć'), screen.getByLabelText('Wygasa')];
    for (const f of fields) expect(f.className.split(' ')).toContain('min-h-11');
    expect(screen.getByRole('button', { name: 'Utwórz link' }).className.split(' ')).toContain('min-h-11');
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

  const link = (over: Record<string, unknown>) => ({ id: 'l1', label: 'beta', maxUses: null, uses: 0, expiresAt: null, revokedAt: null, createdAt: '2026-12-05T00:00:00Z', status: 'active', ...over });

  it('shows a header row and a status badge per link, and Revoke only for active links', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json({ links: [
      link({ id: 'a', label: 'act' }),
      link({ id: 'u', label: 'usd', status: 'used-up', maxUses: 1, uses: 1 }),
      link({ id: 'e', label: 'exp', status: 'expired', expiresAt: '2026-12-01T00:00:00Z' }),
      link({ id: 'r', label: 'rev', status: 'revoked', revokedAt: '2026-12-02T00:00:00Z' }),
    ] })));
    render(<QueryClientProvider client={client()}><LinksPanel slug="aporia" /></QueryClientProvider>);
    await screen.findByText('act');
    expect(screen.getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['Etykieta', 'Użycia', 'Wygasa', 'Status', '']);
    for (const text of ['Aktywny', 'Wykorzystany', 'Wygasły', 'Unieważniony']) expect(screen.getByText(text)).toBeTruthy();
    expect(screen.getAllByRole('button', { name: 'Unieważnij' })).toHaveLength(1);
  });

  it('asks for confirmation before revoking and can cancel', async () => {
    const fetchMock = vi.fn().mockImplementation(async (_u: string, init?: RequestInit) => init?.method === 'DELETE' ? new Response(null, { status: 204 }) : json({ links: [link({})] }));
    vi.stubGlobal('fetch', fetchMock);
    render(<QueryClientProvider client={client()}><LinksPanel slug="aporia" /></QueryClientProvider>);
    fireEvent.click(await screen.findByRole('button', { name: 'Unieważnij' }));
    expect(fetchMock.mock.calls.some(([, i]) => (i as RequestInit | undefined)?.method === 'DELETE')).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Anuluj' }));
    expect(screen.getByRole('button', { name: 'Unieważnij' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Unieważnij' }));
    fireEvent.click(screen.getByRole('button', { name: 'Potwierdź unieważnienie' }));
    await waitFor(() => expect(fetchMock.mock.calls.some(([, i]) => (i as RequestInit | undefined)?.method === 'DELETE')).toBe(true));
  });

  it('keeps every created link in its own banner until dismissed', async () => {
    let n = 0;
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async (_u: string, init?: RequestInit) =>
      init?.method === 'POST' ? json({ id: `l${++n}`, url: `https://x/welcome#t=tok${n}` }, 201) : json({ links: [] })));
    render(<QueryClientProvider client={client()}><LinksPanel slug="aporia" /></QueryClientProvider>);
    fireEvent.change(await screen.findByLabelText('Etykieta'), { target: { value: 'a' } });
    fireEvent.click(screen.getByRole('button', { name: 'Utwórz link' }));
    await screen.findByText('https://x/welcome#t=tok1');
    fireEvent.click(screen.getByRole('button', { name: 'Utwórz link' }));
    await screen.findByText('https://x/welcome#t=tok2');
    expect(screen.getByText('https://x/welcome#t=tok1')).toBeTruthy();
    expect(screen.getAllByRole('button', { name: 'Kopiuj' })).toHaveLength(2);
    fireEvent.click(screen.getAllByRole('button', { name: 'Zamknij' })[0]!);
    expect(screen.queryByText('https://x/welcome#t=tok1')).toBeNull();
    expect(screen.getByText('https://x/welcome#t=tok2')).toBeTruthy();
  });

  it('keeps touch targets at least 44px tall on a phone', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json({ links: [link({})] })));
    render(<QueryClientProvider client={client()}><LinksPanel slug="aporia" /></QueryClientProvider>);
    expect((await screen.findByRole('button', { name: 'Unieważnij' })).className).toContain('min-h-11');
    expect(screen.getByRole('button', { name: 'Utwórz link' }).className).toContain('min-h-11');
  });

  describe('copying a link from the list', () => {
    const writeText = vi.fn();
    const stubClipboard = (impl: () => Promise<void>) => {
      writeText.mockReset().mockImplementation(impl);
      vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
    };
    const stubApi = (links: unknown[], urlReply: () => Response = () => json({ url: 'https://x/aporia/welcome#t=secret' })) => {
      const fetchMock = vi.fn().mockImplementation(async (url: string) => (url.endsWith('/url') ? urlReply() : json({ links })));
      vi.stubGlobal('fetch', fetchMock);
      return fetchMock;
    };
    const renderPanel = () => render(<QueryClientProvider client={client()}><LinksPanel slug="aporia" /></QueryClientProvider>);

    it('offers Copy link only on active rows the server marks copyable, at 44 px', async () => {
      stubApi([
        link({ id: 'a', label: 'act', copyable: true }),
        link({ id: 'l', label: 'legacy', copyable: false }),
        link({ id: 'r', label: 'rev', status: 'revoked', copyable: false }),
      ]);
      renderPanel();
      await screen.findByText('legacy');
      const buttons = screen.getAllByRole('button', { name: 'Kopiuj link' });
      expect(buttons).toHaveLength(1);
      expect(buttons[0]!.className).toContain('min-h-11');
      expect(screen.getAllByRole('button', { name: 'Unieważnij' })).toHaveLength(2);
    });

    it('fetches the URL on click, writes it to the clipboard and says Skopiowano', async () => {
      stubClipboard(async () => {});
      const fetchMock = stubApi([link({ id: 'a', copyable: true })]);
      renderPanel();
      fireEvent.click(await screen.findByRole('button', { name: 'Kopiuj link' }));
      expect(await screen.findByRole('button', { name: 'Skopiowano' })).toBeTruthy();
      expect(fetchMock.mock.calls.map(([u]) => u)).toContain('/api/admin/apps/aporia/share-links/a/url');
      expect(writeText).toHaveBeenCalledWith('https://x/aporia/welcome#t=secret');
      expect(document.body.textContent).not.toContain('secret');
    });

    it('does not keep the URL in the query cache', async () => {
      stubClipboard(async () => {});
      stubApi([link({ id: 'a', copyable: true })]);
      const qc = client();
      render(<QueryClientProvider client={qc}><LinksPanel slug="aporia" /></QueryClientProvider>);
      fireEvent.click(await screen.findByRole('button', { name: 'Kopiuj link' }));
      await screen.findByRole('button', { name: 'Skopiowano' });
      expect(JSON.stringify(qc.getQueryCache().getAll().map((q) => q.state.data))).not.toContain('secret');
    });

    it('shows the URL in the banner for manual copying when the clipboard refuses', async () => {
      stubClipboard(async () => { throw new Error('denied'); });
      stubApi([link({ id: 'a', copyable: true })]);
      renderPanel();
      fireEvent.click(await screen.findByRole('button', { name: 'Kopiuj link' }));
      expect((await screen.findByRole('alert')).textContent).toContain('Nie udało się skopiować');
      expect(screen.getByText('https://x/aporia/welcome#t=secret')).toBeTruthy();
    });

    it('says the link is gone on 404 not-copyable and reloads the list', async () => {
      stubClipboard(async () => {});
      const fetchMock = stubApi([link({ id: 'a', copyable: true })], () => json({ code: 'not-copyable', message: 'SERVER-DETAIL' }, 404));
      renderPanel();
      fireEvent.click(await screen.findByRole('button', { name: 'Kopiuj link' }));
      const alert = await screen.findByRole('alert');
      expect(alert.textContent).toBe('Tego linku nie da się już skopiować. Utwórz nowy link.');
      expect(writeText).not.toHaveBeenCalled();
      await waitFor(() => expect(fetchMock.mock.calls.filter(([u]) => String(u).endsWith('/share-links')).length).toBeGreaterThan(1));
    });

    it('starts the clipboard write inside the click through a Promise-backed ClipboardItem when available', async () => {
      stubClipboard(async () => {});
      class FakeItem { constructor(readonly data: Record<string, Promise<Blob>>) {} }
      vi.stubGlobal('ClipboardItem', FakeItem);
      const write = vi.fn().mockResolvedValue(undefined);
      vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText, write } });
      let release: () => void = () => {};
      const gate = new Promise<void>((r) => { release = r; });
      const fetchMock = vi.fn().mockImplementation(async (url: string) => {
        if (!url.endsWith('/url')) return json({ links: [link({ id: 'a', copyable: true })] });
        await gate;
        return json({ url: 'https://x/aporia/welcome#t=secret' });
      });
      vi.stubGlobal('fetch', fetchMock);
      renderPanel();
      fireEvent.click(await screen.findByRole('button', { name: 'Kopiuj link' }));
      expect(write).toHaveBeenCalledTimes(1);
      release();
      const item = write.mock.calls[0]![0][0] as FakeItem;
      expect(await readBlob(await item.data['text/plain']!)).toBe('https://x/aporia/welcome#t=secret');
      expect(await screen.findByRole('button', { name: 'Skopiowano' })).toBeTruthy();
      expect(writeText).not.toHaveBeenCalled();
    });

    it('shows the localized error for other server failures', async () => {
      stubClipboard(async () => {});
      stubApi([link({ id: 'a', copyable: true })], () => json({ code: 'internal', message: 'SERVER-DETAIL' }, 500));
      renderPanel();
      fireEvent.click(await screen.findByRole('button', { name: 'Kopiuj link' }));
      expect((await screen.findByRole('alert')).textContent).not.toContain('SERVER-DETAIL');
    });
  });
});
