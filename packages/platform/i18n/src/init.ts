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

type NamespaceLoaders = Record<Locale, () => Promise<Record<string, unknown>>>;
const appNamespaces = new Map<string, NamespaceLoaders>();

async function loadBundle(ns: string, loaders: NamespaceLoaders, locale: Locale): Promise<void> {
  if (!i18next.hasResourceBundle(locale, ns)) i18next.addResourceBundle(locale, ns, await loaders[locale]());
}

export async function setLocale(locale: Locale): Promise<void> {
  // A namespace that fails to load falls back to the default locale; it must not block the switch.
  await Promise.allSettled([...appNamespaces].map(([ns, loaders]) => loadBundle(ns, loaders, locale)));
  await i18next.changeLanguage(locale);
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(STORAGE_KEY, locale);
  } catch {
    // Blocked storage only loses persistence; the in-memory locale still changed.
  }
}

export async function addAppNamespace(ns: string, resources: NamespaceLoaders, locale: Locale): Promise<void> {
  appNamespaces.set(ns, resources);
  for (const l of new Set([locale, DEFAULT_LOCALE])) await loadBundle(ns, resources, l);
}

export function createNamespaceHook<R>(ns: string) {
  return function useNsT() {
    const { t } = useTranslation(ns);
    return (key: Paths<R>, options?: Record<string, unknown>): string => t(key, options) as string;
  };
}

export const useCommonT = createNamespaceHook<CommonResources>('common');
