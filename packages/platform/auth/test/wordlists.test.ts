import { describe, expect, it } from 'vitest';
import { WORDLISTS } from '../src/phrase/words';

describe.each(['pl', 'en'] as const)('wordlist %s', (locale) => {
  const list = WORDLISTS[locale];
  it('has at least 2048 unique words', () => {
    expect(new Set(list).size).toBe(list.length);
    expect(list.length).toBeGreaterThanOrEqual(2048);
  });
  it('words are lowercase letters, 3-9 chars, already normalized', () => {
    for (const w of list) expect(w).toMatch(locale === 'pl' ? /^[a-ząćęłńóśźż]{3,9}$/u : /^[a-z]{3,9}$/);
    for (const w of list) expect(w.normalize('NFC')).toBe(w);
  });
});

describe('wordlist pl diacritics', () => {
  it('has no two words that differ only by Polish diacritics', () => {
    const fold = (w: string) => w.replace(/[ąćęłńóśźż]/gu, (c) => 'acelnoszz'['ąćęłńóśźż'.indexOf(c)]!);
    const seen = new Map<string, string>();
    const clashes: string[] = [];
    for (const w of WORDLISTS.pl) {
      const other = seen.get(fold(w));
      if (other) clashes.push(`${other}/${w}`);
      seen.set(fold(w), w);
    }
    expect(clashes).toEqual([]);
  });
});
