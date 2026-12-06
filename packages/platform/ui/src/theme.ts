import { createContext, useCallback, useContext, useSyncExternalStore, type ComponentType } from 'react';

export type ThemeChoice = 'auto' | 'light' | 'dark';
export type ResolvedTheme = 'light' | 'dark';

export const THEME_STORAGE_KEY = 'cortex.theme';
const DARK_QUERY = '(prefers-color-scheme: dark)';

export function resolveTheme(choice: ThemeChoice, systemPrefersDark: boolean): ResolvedTheme {
  if (choice === 'auto') return systemPrefersDark ? 'dark' : 'light';
  return choice;
}

export function readThemeChoice(storage: Pick<Storage, 'getItem'> | null): ThemeChoice {
  try {
    const value = storage?.getItem(THEME_STORAGE_KEY);
    return value === 'light' || value === 'dark' ? value : 'auto';
  } catch {
    return 'auto';
  }
}

function browserStorage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

// Holds the choice only when localStorage refused the write (private mode), so the switch still works for the session.
let unsaved: ThemeChoice | null = null;
const listeners = new Set<() => void>();

function currentChoice(): ThemeChoice {
  return unsaved ?? readThemeChoice(browserStorage());
}

function subscribeChoice(listener: () => void): () => void {
  listeners.add(listener);
  window.addEventListener('storage', listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener('storage', listener);
  };
}

function subscribeSystem(listener: () => void): () => void {
  if (typeof window.matchMedia !== 'function') return () => undefined;
  const query = window.matchMedia(DARK_QUERY);
  query.addEventListener('change', listener);
  return () => query.removeEventListener('change', listener);
}

function systemPrefersDark(): boolean {
  return typeof window.matchMedia === 'function' && window.matchMedia(DARK_QUERY).matches;
}

export function useThemePreference(): { choice: ThemeChoice; resolved: ResolvedTheme; setChoice(c: ThemeChoice): void } {
  const choice = useSyncExternalStore(subscribeChoice, currentChoice, () => 'auto' as const);
  const dark = useSyncExternalStore(subscribeSystem, systemPrefersDark, () => false);
  const setChoice = useCallback((next: ThemeChoice) => {
    try {
      browserStorage()?.setItem(THEME_STORAGE_KEY, next);
      unsaved = null;
    } catch {
      unsaved = next;
    }
    listeners.forEach((l) => l());
  }, []);
  return { choice, resolved: resolveTheme(choice, dark), setChoice };
}

export interface HeaderApp {
  slug: string;
  isAdmin: boolean;
  brand?: string;
  Actions?: ComponentType;
}

export interface ChromeTheme {
  themeClass: string | null;
  setThemeClass(c: string | null): void;
  headerApp: HeaderApp | null;
  setHeaderApp(app: HeaderApp | null): void;
}

export const ChromeThemeContext = createContext<ChromeTheme>({
  themeClass: null,
  setThemeClass: () => undefined,
  headerApp: null,
  setHeaderApp: () => undefined,
});

export function useChromeTheme(): ChromeTheme {
  return useContext(ChromeThemeContext);
}
