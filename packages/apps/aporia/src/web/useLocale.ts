import { useTranslation } from 'react-i18next';
import { isLocale, type Locale } from '@cortex/platform-core';
import { errorKey } from './errors';
import type { useAporiaT } from './t';

export function useLocale(): Locale {
  const { i18n } = useTranslation();
  return isLocale(i18n.language) ? i18n.language : 'pl';
}

export function errorText(err: unknown, t: ReturnType<typeof useAporiaT>): string {
  return t(errorKey(err));
}
