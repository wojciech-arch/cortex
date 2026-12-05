import { describe, expect, it } from 'vitest';
import { ApiError } from '@cortex/platform-ui';
import { aporiaPl } from '../../src/web/locales/pl';
import { errorKey } from '../../src/web/errors';

describe('errorKey', () => {
  it('maps server codes to locale keys that exist', () => {
    for (const code of ['daily-limit', 'ai-budget', 'signed-out', 'precondition', 'network']) {
      const key = errorKey(new ApiError(400, code, 'raw'));
      expect(aporiaPl.errors[key.slice('errors.'.length) as keyof typeof aporiaPl.errors]).toBeTruthy();
    }
    expect(errorKey(new ApiError(429, 'daily-limit', 'raw'))).toBe('errors.dailyLimit');
  });

  it('falls back to the generic key for unknown codes and non-API errors', () => {
    expect(errorKey(new ApiError(502, 'http-502', 'raw'))).toBe('errors.generic');
    expect(errorKey(new Error('x'))).toBe('errors.generic');
  });
});
