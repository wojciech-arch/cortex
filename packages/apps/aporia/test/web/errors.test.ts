import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '@cortex/platform-ui';
import { aporiaPl } from '../../src/web/locales/pl';
import { aporiaEn } from '../../src/web/locales/en';
import { KEY_BY_CODE, dialogErrorKey, errorKey } from '../../src/web/errors';
import { api } from '../../src/web/api';

const text = (res: typeof aporiaPl, key: string): unknown => res.errors[key.slice('errors.'.length) as keyof typeof res.errors];

describe('errorKey', () => {
  it('every mapped code resolves to non-empty text in pl and en', () => {
    for (const [code, key] of Object.entries(KEY_BY_CODE)) {
      expect(errorKey(new ApiError(400, code, 'raw'))).toBe(key);
      for (const res of [aporiaPl, aporiaEn]) expect(text(res, key), code).toBeTruthy();
    }
  });

  it('maps the per-user AI cap to a calm come-back-tomorrow message', () => {
    expect(errorKey(new ApiError(429, 'ai-user-quota', 'raw'))).toBe('errors.aiUserQuota');
    expect(aporiaPl.errors.aiUserQuota).toMatch(/jutro/);
    expect(aporiaEn.errors.aiUserQuota).toMatch(/tomorrow/);
  });

  it('maps the session dialog refusals to Polish text with a way forward', () => {
    expect(aporiaPl.errors[errorKey(new ApiError(409, 'not-revealed', 'raw')).slice(7) as keyof typeof aporiaPl.errors])
      .toBe('Odkryj wszystkie karty, zanim zaczniesz dialog.');
    expect(aporiaPl.errors[errorKey(new ApiError(409, 'same-mode', 'raw')).slice(7) as keyof typeof aporiaPl.errors])
      .toBe('Ten tryb jest już aktywny. Napisz wiadomość albo wybierz inny tryb.');
    for (const code of ['turn-limit', 'busy', 'ai-unavailable', 'ai-user-quota']) expect(errorKey(new ApiError(409, code, 'raw')), code).not.toBe('errors.generic');
  });

  it('reads a bad request for spread analysis as the two-card rule, and leaves other modes alone', () => {
    const bad = new ApiError(400, 'bad-request', 'raw');
    expect(aporiaPl.errors[dialogErrorKey(bad, 'spread').slice(7) as keyof typeof aporiaPl.errors])
      .toBe('Analiza rozkładu wymaga co najmniej dwóch kart. Wybierz inny tryb.');
    expect(dialogErrorKey(bad, 'self')).toBe('errors.badRequest');
    expect(dialogErrorKey(new ApiError(409, 'busy', 'raw'), 'spread')).toBe('errors.busy');
  });

  it('falls back to generic for unknown codes, prototype names and non-API errors', () => {
    for (const code of ['http-502', 'invalid-response', 'constructor', 'toString', '__proto__', 'nope']) {
      expect(errorKey(new ApiError(500, code, 'raw')), code).toBe('errors.generic');
    }
    expect(errorKey(new Error('x'))).toBe('errors.generic');
  });
});

describe('api path encoding', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('encodes string ids in the request URL', async () => {
    const fetchMock = vi.fn(async () => new Response(null, { status: 204 }));
    vi.stubGlobal('fetch', fetchMock);
    await api.deleteSession('a/b?c');
    await api.setCardStatus('x/../y', 'draft');
    expect(fetchMock.mock.calls.map((c) => (c as unknown[])[0])).toEqual([
      '/api/a/aporia/sessions/a%2Fb%3Fc',
      '/api/a/aporia/admin/cards/x%2F..%2Fy/status',
    ]);
  });
});
