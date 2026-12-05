import { ApiError } from '@cortex/platform-ui';
import type { useCommonT } from '@cortex/platform-i18n';

type CommonT = ReturnType<typeof useCommonT>;

export function isAbort(err: unknown): boolean {
  return typeof err === 'object' && err !== null && 'name' in err && err.name === 'AbortError';
}

/** Maps an error to localized copy by code only; server messages are never shown. */
export function errorText(t: CommonT, err: unknown): string {
  if (!(err instanceof ApiError)) return t('errors.generic');
  if (err.code.startsWith('link-')) return t('phrase.linkInvalid');
  switch (err.code) {
    case 'network': return t('errors.network');
    case 'signed-out': case 'http-401': return t('errors.signedOut');
    case 'forbidden': case 'http-403': return t('errors.forbidden');
    case 'too-many-attempts': return t('phrase.tooMany');
    case 'http-429': return t('errors.rateLimited');
    case 'phrase-unknown': return t('phrase.unknown');
    case 'unavailable': return t('errors.unavailable');
    case 'budget': return t('errors.budget');
    default: return t('errors.generic');
  }
}
