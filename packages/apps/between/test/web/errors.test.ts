import { describe, expect, it } from 'vitest';
import { ApiError } from '@cortex/platform-ui';
import { DISCUSSION_ERROR_CODES } from '../../src/server/types';
import { errorKey } from '../../src/web/errors';
import { betweenEn } from '../../src/web/locales/en';
import { betweenPl } from '../../src/web/locales/pl';

const text = (locale: { errors: Record<string, string> }, key: string) => locale.errors[key.replace(/^errors\./, '')];
const SERVER_CODES = [...DISCUSSION_ERROR_CODES, 'ai-budget', 'ai-user-quota', 'ai-unavailable', 'internal', 'network', 'signed-out', 'forbidden'];

describe('errorKey', () => {
  it.each(SERVER_CODES)('maps %s to its own text in both languages', (code) => {
    const key = errorKey(new ApiError(409, code, 'SERVER TEXT'));
    expect(key).not.toBe('errors.generic');
    expect(text(betweenPl, key)).toBeTruthy();
    expect(text(betweenEn, key)).toBeTruthy();
  });
  it('falls back to the generic text for an unknown code or a non-API error', () => {
    expect(errorKey(new ApiError(418, 'teapot', 'SERVER TEXT'))).toBe('errors.generic');
    expect(errorKey(new Error('x'))).toBe('errors.generic');
  });
  it('never promises a saved answer outside the conversation', () => {
    expect(text(betweenPl, errorKey(new ApiError(503, 'ai-unavailable', 'x')))).not.toMatch(/zapisan/i);
    expect(text(betweenEn, errorKey(new ApiError(503, 'ai-unavailable', 'x')))).not.toMatch(/saved/i);
  });
});
