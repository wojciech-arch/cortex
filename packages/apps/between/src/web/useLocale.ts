import { useTranslation } from 'react-i18next';
import { isLocale, type Locale } from '@cortex/platform-core';
import { ApiError } from '@cortex/platform-ui';
import { errorKey } from './errors';
import type { useBetweenT } from './t';

export function useLocale(): Locale {
  const { i18n } = useTranslation();
  return isLocale(i18n.language) ? i18n.language : 'pl';
}

/** Never the raw server message: it is English only. */
export function errorText(err: unknown, t: ReturnType<typeof useBetweenT>): string {
  return t(errorKey(err));
}

export function errorCode(err: unknown): string | null {
  return err instanceof ApiError ? err.code : null;
}
