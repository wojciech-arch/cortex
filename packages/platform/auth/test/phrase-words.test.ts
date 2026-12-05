import { describe, expect, it } from 'vitest';
import { WORDLISTS, generatePhrase, normalizePhrase, phraseLookup } from '../src/phrase/words';

const words = ['kot', 'most', 'zima', 'sól', 'latarnia', 'żaba'];

describe('phrases', () => {
  it('generates 5 words from the list joined by hyphens', () => {
    const p = generatePhrase(words);
    expect(p.split('-')).toHaveLength(5);
    expect(p.split('-').every((w) => words.includes(w))).toBe(true);
  });
  it('normalizes messy input', () => {
    expect(normalizePhrase('  Kot, MOST  zima_Sól.latarnia ')).toBe('kot-most-zima-sol-latarnia');
    expect(normalizePhrase('kot-most-zima-sól-latarnia')).toBe('kot-most-zima-sol-latarnia');
  });
  it('folds diacritics and ł, and splits on any dash', () => {
    expect(normalizePhrase('Żaba–Sól—ŁÓDŹ gęś‐źdźbło')).toBe('zaba-sol-lodz-ges-zdzblo');
    expect(normalizePhrase('zaba sol lodz ges zdzblo')).toBe(normalizePhrase('żaba-sól-łódź-gęś-źdźbło'));
    expect(normalizePhrase('cafe\u0301')).toBe('cafe');
  });
  it.each(['pl', 'en'] as const)('folding the %s word list produces no collisions and no split words', (locale) => {
    const folded = WORDLISTS[locale].map(normalizePhrase);
    expect(new Set(folded).size).toBe(WORDLISTS[locale].length);
    for (const w of folded) expect(w).toMatch(/^[a-z]+$/);
  });
  it('lookup depends on the pepper', () => {
    expect(phraseLookup('a'.repeat(32), 'kot')).not.toBe(phraseLookup('b'.repeat(32), 'kot'));
    expect(phraseLookup('a'.repeat(32), 'kot')).toMatch(/^[0-9a-f]{64}$/);
  });
});
