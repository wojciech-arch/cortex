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
  it.each([
    'He says you were late.', 'She says it was fine.', 'He said you forgot.', 'She said you left early.', 'He told me you were angry.',
    'She told me about the trip.', 'He claims you knew.', 'She claims it was planned.', 'Your husband said you agreed?',
    'Your wife said it was late.', 'Your ex said you moved out.', 'Your partner thinks you were upset.',
    'Twój mąż powiedział, że się zgodziłaś?', 'Twoja żona powiedziała, że to było późno.', 'Jej zdaniem wyszedłeś wcześniej?',
    'Jego zdaniem to było zaplanowane?', 'On mówi, że się spóźniłaś.', 'Ona mówi, że było inaczej.', 'On powiedział, że wiedziałaś.',
    'Ona powiedziała, że wyjechałeś.', 'Mąż mówi, że się zgodziłaś?', 'Żona mówi, że to było późno.',
  ])('flags the role or pronoun paraphrase in %s', (q) => {
    expect(hasAttribution(q)).toBe(true);
  });
  it('leaves an ordinary question about the person\'s own account alone', () => {
    for (const q of ['What did you say to him then?', 'What did she do next, as you saw it?', 'Co wtedy powiedziałaś?', 'Co on wtedy zrobił, jak to widziałeś?']) {
      expect(hasAttribution(q)).toBe(false);
    }
  });
  it('isLeak combines both checks', () => {
    expect(isLeak('What happened next?', ['I left at nine'])).toBe(false);
    expect(isLeak('Your partner says you left.', [])).toBe(true);
  });
});
