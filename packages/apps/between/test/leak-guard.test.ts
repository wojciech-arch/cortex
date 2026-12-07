import { describe, expect, it } from 'vitest';
import { hasAttribution, isLeak, normalizeWords, sharesRun } from '../src/server/leak-guard';

describe('leak guard', () => {
  it('normalizes case, punctuation and Polish diacritics', () => {
    expect(normalizeWords('Zażółć, GĘŚLĄ jaźń!')).toEqual(['zazolc', 'gesla', 'jazn']);
  });
  it('flags 5 shared consecutive words, not 4', () => {
    const other = ['He never asks me before he books anything'];
    expect(sharesRun('Did you ever ask before he books anything big?', other)).toBe(false);
    expect(sharesRun('Is it true that he never asks me before booking?', other)).toBe(true);
  });
  it('matches across diacritics and punctuation', () => {
    expect(sharesRun('Czy on nigdy nie pyta mnie o zdanie?', ['on NIGDY nie pyta, mnie o nic'])).toBe(true);
  });
  it('flags attribution phrases in pl and en', () => {
    for (const q of ['Your partner said you forgot.', 'They told me it was late.', 'Twój partner powiedział, że…', 'Druga strona mówi coś innego.', 'Według drugiej osoby było inaczej.']) {
      expect(hasAttribution(q)).toBe(true);
    }
    expect(hasAttribution('What happened next, step by step?')).toBe(false);
  });
  it('isLeak combines both checks', () => {
    expect(isLeak('What happened next?', ['I left at nine'])).toBe(false);
    expect(isLeak('Your partner says you left.', [])).toBe(true);
  });
});
