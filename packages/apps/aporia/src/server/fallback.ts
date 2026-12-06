import type { Locale } from '@cortex/platform-core';

export const isFilled = (v: string | null | undefined): v is string => typeof v === 'string' && v.trim().length > 0;

/**
 * The requested locale first, then the main language, then any other: a field missing from the main language
 * (a retired card or a draft spread authored before a switch) still renders instead of disappearing.
 */
export function inFallbackOrder<T extends { locale: string }>(rows: readonly T[], locale: Locale, main: Locale): T[] {
  const rank = (l: string) => (l === locale ? 0 : l === main ? 1 : 2);
  return [...rows].sort((a, b) => rank(a.locale) - rank(b.locale) || a.locale.localeCompare(b.locale));
}

export function firstFilled<T>(rows: readonly T[], field: (row: T) => string | null): string | null {
  for (const row of rows) {
    const v = field(row);
    if (isFilled(v)) return v;
  }
  return null;
}
