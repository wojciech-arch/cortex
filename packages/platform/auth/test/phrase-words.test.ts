import { describe, expect, it } from 'vitest';
import { generatePhrase, normalizePhrase, phraseLookup } from '../src/phrase/words';

const words = ['kot', 'most', 'zima', 'sól', 'latarnia', 'żaba'];

describe('phrases', () => {
  it('generates 5 words from the list joined by hyphens', () => {
    const p = generatePhrase(words);
    expect(p.split('-')).toHaveLength(5);
    expect(p.split('-').every((w) => words.includes(w))).toBe(true);
  });
  it('normalizes messy input', () => {
    expect(normalizePhrase('  Kot, MOST  zima_Sól.latarnia ')).toBe('kot-most-zima-sól-latarnia');
    expect(normalizePhrase('kot-most-zima-sól-latarnia')).toBe('kot-most-zima-sól-latarnia');
  });
  it('lookup depends on the pepper', () => {
    expect(phraseLookup('a'.repeat(32), 'kot')).not.toBe(phraseLookup('b'.repeat(32), 'kot'));
    expect(phraseLookup('a'.repeat(32), 'kot')).toMatch(/^[0-9a-f]{64}$/);
  });
});
