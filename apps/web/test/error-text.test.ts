import { beforeAll, describe, expect, it } from 'vitest';
import i18next from 'i18next';
import { ApiError } from '@cortex/platform-ui';
import { initI18n } from '@cortex/platform-i18n';
import { errorText, isAbort } from '../src/errorText';

const t = (key: string): string => i18next.t(`common:${key}`);

beforeAll(async () => { await initI18n('pl'); });

describe('errorText', () => {
  const cases: Array<[ApiError, string]> = [
    [new ApiError(0, 'network', 'RAW'), 'errors.network'],
    [new ApiError(401, 'signed-out', 'RAW'), 'errors.signedOut'],
    [new ApiError(403, 'forbidden', 'RAW'), 'errors.forbidden'],
    [new ApiError(429, 'http-429', 'RAW'), 'errors.rateLimited'],
    [new ApiError(429, 'too-many-attempts', 'RAW'), 'phrase.tooMany'],
    [new ApiError(401, 'phrase-unknown', 'RAW'), 'phrase.unknown'],
    [new ApiError(400, 'link-expired', 'RAW'), 'phrase.linkInvalid'],
    [new ApiError(502, 'unavailable', 'RAW'), 'errors.unavailable'],
    [new ApiError(500, 'server-error', 'RAW'), 'errors.generic'],
  ];
  it.each(cases)('maps %j to a localized string, never the raw message', (err, key) => {
    const text = errorText(t as never, err);
    expect(text).toBe(t(key));
    expect(text).not.toContain('RAW');
  });
  it('falls back to generic for non-API errors', () => {
    expect(errorText(t as never, new Error('boom'))).toBe(t('errors.generic'));
  });
  it('recognises aborts', () => {
    expect(isAbort(new DOMException('x', 'AbortError'))).toBe(true);
    expect(isAbort(new Error('x'))).toBe(false);
  });
});
