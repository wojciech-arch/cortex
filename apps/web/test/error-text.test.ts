import { beforeAll, describe, expect, it } from 'vitest';
import { renderHook } from '@testing-library/react';
import { ApiError } from '@cortex/platform-ui';
import { initI18n, useCommonT } from '@cortex/platform-i18n';
import { errorText, isAbort } from '../src/errorText';

let t: ReturnType<typeof useCommonT>;

beforeAll(async () => {
  await initI18n('pl');
  t = renderHook(() => useCommonT()).result.current;
});

describe('errorText', () => {
  const cases: Array<[ApiError, Parameters<typeof t>[0]]> = [
    [new ApiError(0, 'network', 'RAW'), 'errors.network'],
    [new ApiError(401, 'signed-out', 'RAW'), 'errors.signedOut'],
    [new ApiError(403, 'forbidden', 'RAW'), 'errors.forbidden'],
    [new ApiError(429, 'http-429', 'RAW'), 'errors.rateLimited'],
    [new ApiError(429, 'too-many-attempts', 'RAW'), 'phrase.tooMany'],
    [new ApiError(401, 'phrase-unknown', 'RAW'), 'phrase.unknown'],
    [new ApiError(400, 'link-expired', 'RAW'), 'phrase.linkExpired'],
    [new ApiError(400, 'link-revoked', 'RAW'), 'phrase.linkRevoked'],
    [new ApiError(400, 'link-exhausted', 'RAW'), 'phrase.linkExhausted'],
    [new ApiError(400, 'link-invalid', 'RAW'), 'phrase.linkInvalid'],
    [new ApiError(502, 'unavailable', 'RAW'), 'errors.unavailable'],
    [new ApiError(403, 'owner', 'RAW'), 'errors.owner'],
    [new ApiError(403, 'admin-only', 'RAW'), 'errors.adminOnly'],
    [new ApiError(403, 'other-apps', 'RAW'), 'errors.otherApps'],
    [new ApiError(409, 'email-taken', 'RAW'), 'errors.emailTaken'],
    [new ApiError(404, 'not-member', 'RAW'), 'errors.notFoundItem'],
    [new ApiError(400, 'bad-request', 'RAW'), 'errors.badRequest'],
    [new ApiError(500, 'server-error', 'RAW'), 'errors.generic'],
  ];
  it.each(cases)('maps %j to a localized string, never the raw message', (err, key) => {
    const text = errorText(t, err);
    expect(text).toBe(t(key));
    expect(text).not.toContain('RAW');
  });
  it('tells an app admin to ask the superadmin, in words that name the reason', () => {
    expect(errorText(t, new ApiError(403, 'admin-only', 'RAW')))
      .toBe('Tylko superadministrator może zmienić lub usunąć administratora aplikacji. Poproś superadministratora.');
    expect(errorText(t, new ApiError(403, 'other-apps', 'RAW')))
      .toBe('Ta osoba ma dostęp także do innych aplikacji. Poproś superadministratora o zmianę hasła.');
  });
  it('falls back to generic for non-API errors', () => {
    expect(errorText(t, new Error('boom'))).toBe(t('errors.generic'));
  });
  it('recognises aborts', () => {
    expect(isAbort(new DOMException('x', 'AbortError'))).toBe(true);
    expect(isAbort(new Error('x'))).toBe(false);
  });
});
