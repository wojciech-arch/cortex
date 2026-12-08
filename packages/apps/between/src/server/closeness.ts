import type { CaseFile } from './casefile';
import { hasAttribution, normalizeWords, sharesRun } from './leak-guard';
import { other, type Side } from './types';

export const CLOSER_BELOW_PERCENT = 50;
/** At most every 3rd question of a side is an automatic bring-closer question. */
export const ORDINARY_QUESTIONS_BETWEEN = 2;
const MIN_EVENTS = 3;
const MAX_NAME_WORDS = 6;
const MIN_NAME_LETTERS = 3;
/** Stricter than the 5-word question check: a name is at most 6 words, so a 4-word copy would otherwise pass. */
const NAME_RUN_WORDS = 4;

const told = (e: CaseFile['events'][number], side: Side): boolean => e.versions.some((v) => v.side === side);

/** Measures what the two talk about, not how they feel: an event counts once both sides described it, however differently. */
export function sameEventsPercent(cf: CaseFile): number | null {
  const { events } = cf;
  if (events.length < MIN_EVENTS || !events.some((e) => told(e, 'a')) || !events.some((e) => told(e, 'b'))) return null;
  const both = events.filter((e) => told(e, 'a') && told(e, 'b')).length;
  return Math.round((100 * both) / events.length);
}

/** The name is the one thing the interviewer may pass on, so it must be short, neutral and not the other side's own words. */
function usableName(name: string, otherSideTexts: readonly string[]): boolean {
  const words = normalizeWords(name);
  return words.length >= 1 && words.length <= MAX_NAME_WORDS && words.join('').length >= MIN_NAME_LETTERS
    && !hasAttribution(name) && !sharesRun(name, otherSideTexts, NAME_RUN_WORDS);
}

/**
 * Trusts the case-file model to keep event ids and their order (the prompt asks for it), so the first match is the
 * oldest event; a renumbered event could be asked about once more.
 */
export function pickCloserEvent(
  cf: CaseFile, side: Side, askedIds: readonly string[], otherSideTexts: readonly string[],
): { id: string; name: string } | null {
  const asked = new Set(askedIds);
  for (const e of cf.events) {
    if (e.name === undefined || !told(e, other(side)) || told(e, side) || asked.has(e.id)) continue;
    if (usableName(e.name, otherSideTexts)) return { id: e.id, name: e.name };
  }
  return null;
}

export function autoCloserDue(percent: number | null, questionsSinceCloser: number): boolean {
  return percent !== null && percent < CLOSER_BELOW_PERCENT && questionsSinceCloser >= ORDINARY_QUESTIONS_BETWEEN;
}
