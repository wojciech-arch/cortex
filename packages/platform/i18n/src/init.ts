import i18next, { type i18n } from 'i18next';
import { initReactI18next, useTranslation } from 'react-i18next';
import { DEFAULT_LOCALE, isLocale, type Locale } from '@cortex/platform-core';
import { commonEn } from './resources/en';
import { commonPl, type CommonResources } from './resources/pl';
import type { Paths } from './typed';

const STORAGE_KEY = 'cortex.locale';

function readStored(): string | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage.getItem(STORAGE_KEY) : null;
  } catch {
    return null;
  }
}

export function getInitialLocale(): Locale {
  const stored = readStored();
  if (isLocale(stored)) return stored;
  const nav = typeof navigator !== 'undefined' ? navigator.language.slice(0, 2) : '';
  return isLocale(nav) ? nav : DEFAULT_LOCALE;
}

export async function initI18n(locale: Locale): Promise<i18n> {
  await i18next.use(initReactI18next).init({
    lng: locale,
    fallbackLng: DEFAULT_LOCALE,
    ns: ['common'],
    defaultNS: 'common',
    resources: { pl: { common: commonPl }, en: { common: commonEn } },
    interpolation: { escapeValue: false },
  });
  return i18next;
}

export async function setLocale(locale: Locale): Promise<void> {
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(STORAGE_KEY, locale);
  } catch {
    // Blocked storage only loses persistence; the in-memory locale still changes.
  }
  await i18next.changeLanguage(locale);
}

export async function addAppNamespace(ns: string, resources: Record<Locale, () => Promise<Record<string, unknown>>>, locale: Locale): Promise<void> {
  for (const l of [locale, DEFAULT_LOCALE] as const) {
    if (!i18next.hasResourceBundle(l, ns)) i18next.addResourceBundle(l, ns, await resources[l]());
  }
}

export function createNamespaceHook<R>(ns: string) {
  return function useNsT() {
    const { t } = useTranslation(ns);
    return (key: Paths<R>, options?: Record<string, unknown>): string => t(key, options) as string;
  };
}

export const useCommonT = createNamespaceHook<CommonResources>('common');
