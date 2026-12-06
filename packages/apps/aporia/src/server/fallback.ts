import type { Locale } from '@cortex/platform-core';

export const isFilled = (v: string | null | undefined): v is string => typeof v === 'string' && v.trim().length > 0;

/**
 * The requested locale, then the main language. A blank field in the main-language row stays blank: an axiom's
 * empty potential must never show another language's text. Only an item with no row in either language (a pl-only
 * retired card after a switch to en) falls through to the remaining languages, so past journals still render.
 */
export function inFallbackOrder<T extends { locale: string }>(rows: readonly T[], locale: Locale, main: Locale): T[] {
  const own = rows.filter((r) => r.locale === locale);
  const primary = locale === main ? own : [...own, ...rows.filter((r) => r.locale === main)];
  return primary.length > 0 ? primary : [...rows].sort((a, b) => a.locale.localeCompare(b.locale));
}

export function firstFilled<T>(rows: readonly T[], field: (row: T) => string | null): string | null {
  for (const row of rows) {
    const v = field(row);
    if (isFilled(v)) return v;
  }
  return null;
}
