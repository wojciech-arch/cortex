const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').replace(/[łŁ]/g, 'l').toLowerCase();

export function normalizeWords(text: string): string[] {
  return fold(text).split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 0);
}

export function sharesRun(candidate: string, others: readonly string[], n = 5): boolean {
  const words = normalizeWords(candidate);
  if (words.length < n) return false;
  const grams = new Set<string>();
  for (const o of others) {
    const ow = normalizeWords(o);
    for (let i = 0; i + n <= ow.length; i++) grams.add(ow.slice(i, i + n).join(' '));
  }
  for (let i = 0; i + n <= words.length; i++) if (grams.has(words.slice(i, i + n).join(' '))) return true;
  return false;
}

// Folded (no diacritics, lower case); matched against the folded, space-joined question.
const ATTRIBUTION = [
  'your partner said', 'your partner says', 'they told me', 'they said', 'the other person said', 'the other side says', 'according to the other',
  'twoj partner powiedzial', 'twoja partnerka powiedziala', 'partner mowi', 'partnerka mowi', 'druga strona mowi', 'druga strona powiedziala',
  'druga osoba mowi', 'wedlug drugiej osoby', 'wedlug drugiej strony', 'on twierdzi', 'ona twierdzi', 'powiedzial mi', 'powiedziala mi',
  'he says', 'she says', 'he said', 'she said', 'he told me', 'she told me', 'he claims', 'she claims',
  'your husband said', 'your wife said', 'your ex said', 'your partner thinks',
  'twoj maz powiedzial', 'twoja zona powiedziala', 'jej zdaniem', 'jego zdaniem', 'on mowi', 'ona mowi', 'on powiedzial', 'ona powiedziala',
  'maz mowi', 'zona mowi',
];

export function hasAttribution(candidate: string): boolean {
  const joined = ` ${normalizeWords(candidate).join(' ')} `;
  return ATTRIBUTION.some((p) => joined.includes(` ${p} `));
}

export const isLeak = (candidate: string, otherSideTexts: readonly string[]): boolean =>
  hasAttribution(candidate) || sharesRun(candidate, otherSideTexts);
