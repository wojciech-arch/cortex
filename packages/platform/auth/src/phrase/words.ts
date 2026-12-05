import { createHmac, randomInt } from 'node:crypto';
import type { Locale } from '@cortex/platform-core';
import { WORDS_EN } from './wordlist.en';
import { WORDS_PL } from './wordlist.pl';

export const PHRASE_WORDS = 5;
export const WORDLISTS: Record<Locale, readonly string[]> = { pl: WORDS_PL, en: WORDS_EN };

export function generatePhrase(words: readonly string[], count = PHRASE_WORDS): string {
  if (words.length === 0) throw new Error('Word list is empty; pass a list with at least 2048 words.');
  const picked: string[] = [];
  for (let i = 0; i < count; i++) picked.push(words[randomInt(words.length)]!);
  return picked.join('-');
}

// Every stored lookup is computed from this form, so changing it orphans existing phrases.
// Folding lets a phrase typed without Polish diacritics or with typographic dashes still match.
export function normalizePhrase(input: string): string {
  return input
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/[łŁ]/g, 'l')
    .toLowerCase()
    .split(/[\s\p{Pd}_.,;:]+/u)
    .filter((w) => w.length > 0)
    .join('-');
}

export function phraseLookup(pepper: string, normalized: string): string {
  return createHmac('sha256', pepper).update(normalized).digest('hex');
}
