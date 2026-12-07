import { useTranslation } from 'react-i18next';
import { isLocale, type Locale } from '@cortex/platform-core';
import { ApiError } from '@cortex/platform-ui';
import type { useBetweenT } from './t';

export function useLocale(): Locale {
  const { i18n } = useTranslation();
  return isLocale(i18n.language) ? i18n.language : 'pl';
}

/** Server messages are written to be actionable, so they are shown as they are; anything else gets the generic text. */
export function errorText(err: unknown, t: ReturnType<typeof useBetweenT>): string {
  return err instanceof ApiError ? err.message : t('errors.generic');
}

export function errorCode(err: unknown): string | null {
  return err instanceof ApiError ? err.code : null;
}
