import { afterEach, describe, expect, it, vi } from 'vitest';
import { apiFetch, ApiError } from '../src/api';

afterEach(() => vi.unstubAllGlobals());

describe('apiFetch', () => {
  it('sends JSON with credentials and parses the reply', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ a: 1 }), { status: 200, headers: { 'content-type': 'application/json' } }));
    vi.stubGlobal('fetch', fetchMock);
    expect(await apiFetch<{ a: number }>('/api/x', { method: 'POST', json: { b: 2 } })).toEqual({ a: 1 });
    expect(fetchMock.mock.calls[0]![1]).toMatchObject({ credentials: 'include', body: '{"b":2}' });
  });
  it('throws ApiError with code and message', async () => {
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async () => new Response(JSON.stringify({ code: 'forbidden', message: 'no' }), { status: 403 })));
    await expect(apiFetch('/api/x')).rejects.toMatchObject({ status: 403, code: 'forbidden', message: 'no' });
    await expect(apiFetch('/api/x')).rejects.toBeInstanceOf(ApiError);
  });
  it('keeps the parsed error body on the ApiError, so a caller can read structured details', async () => {
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async () => new Response(JSON.stringify({ code: 'conflict', message: 'no', ids: ['a', 'b'] }), { status: 409 })));
    await expect(apiFetch('/api/x')).rejects.toMatchObject({ status: 409, code: 'conflict', body: { code: 'conflict', message: 'no', ids: ['a', 'b'] } });
  });
  it('returns undefined for 204', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status: 204 })));
    expect(await apiFetch('/api/x')).toBeUndefined();
  });
  it('falls back to http-<status> when the error body is not JSON', async () => {
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async () => new Response('<html>bad gateway</html>', { status: 502 })));
    await expect(apiFetch('/api/x')).rejects.toMatchObject({ status: 502, code: 'http-502' });
  });
  it('falls back to http-<status> when the JSON body has no code', async () => {
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async () => new Response(JSON.stringify({ message: 'x' }), { status: 500 })));
    await expect(apiFetch('/api/x')).rejects.toMatchObject({ status: 500, code: 'http-500' });
  });
  it('maps network failures to ApiError with code network', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
    await expect(apiFetch('/api/x')).rejects.toMatchObject({ status: 0, code: 'network' });
  });
  it('throws ApiError invalid-response when a success body is not JSON', async () => {
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async () => new Response('oops', { status: 200 })));
    await expect(apiFetch('/api/x')).rejects.toMatchObject({ status: 200, code: 'invalid-response' });
  });
});

describe('apiFetch hardening', () => {
  it('rethrows aborts unchanged', async () => {
    const abort = new DOMException('aborted', 'AbortError');
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(abort));
    await expect(apiFetch('/api/x', { signal: AbortSignal.abort() })).rejects.toBe(abort);
  });
  it('keeps the cause on network errors', async () => {
    const cause = new TypeError('Failed to fetch');
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(cause));
    await expect(apiFetch('/api/x')).rejects.toMatchObject({ code: 'network', cause });
  });
  it('preserves Headers instances and tuple arrays', async () => {
    const fetchMock = vi.fn().mockImplementation(async () => new Response('{}', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    await apiFetch('/api/x', { json: {}, headers: new Headers({ 'x-a': '1' }) });
    await apiFetch('/api/x', { json: {}, headers: [['x-b', '2']] });
    const h1 = new Headers(fetchMock.mock.calls[0]![1].headers);
    const h2 = new Headers(fetchMock.mock.calls[1]![1].headers);
    expect(h1.get('x-a')).toBe('1');
    expect(h1.get('content-type')).toBe('application/json');
    expect(h2.get('x-b')).toBe('2');
  });
  it('does not duplicate a caller Content-Type', async () => {
    const fetchMock = vi.fn().mockImplementation(async () => new Response('{}', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    await apiFetch('/api/x', { json: {}, headers: { 'Content-Type': 'application/vnd.api+json' } });
    expect(new Headers(fetchMock.mock.calls[0]![1].headers).get('content-type')).toBe('application/vnd.api+json');
  });
  it('keeps the code when message is not a string', async () => {
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async () => new Response(JSON.stringify({ code: 'forbidden', message: 42 }), { status: 403 })));
    await expect(apiFetch('/api/x')).rejects.toMatchObject({ code: 'forbidden' });
  });
});
