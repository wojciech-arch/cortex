import type { CaseFile } from './casefile';
import { other, type Side } from './types';

export const CLOSER_BELOW_PERCENT = 50;
/** At most every 3rd question of a side is an automatic bring-closer question. */
export const ORDINARY_QUESTIONS_BETWEEN = 2;
const MIN_EVENTS = 3;

const told = (e: CaseFile['events'][number], side: Side): boolean => e.versions.some((v) => v.side === side);

/** Measures what the two talk about, not how they feel: an event counts once both sides described it, however differently. */
export function sameEventsPercent(cf: CaseFile): number | null {
  const { events } = cf;
  if (events.length < MIN_EVENTS || !events.some((e) => told(e, 'a')) || !events.some((e) => told(e, 'b'))) return null;
  const both = events.filter((e) => told(e, 'a') && told(e, 'b')).length;
  return Math.round((100 * both) / events.length);
}

/** Events are kept in the order they were first told, so the first match is the oldest one. */
export function pickCloserEvent(cf: CaseFile, side: Side, askedIds: readonly string[]): { id: string; name: string } | null {
  const asked = new Set(askedIds);
  for (const e of cf.events) {
    if (e.name !== undefined && told(e, other(side)) && !told(e, side) && !asked.has(e.id)) return { id: e.id, name: e.name };
  }
  return null;
}

export function autoCloserDue(percent: number | null, questionsSinceCloser: number): boolean {
  return percent !== null && percent < CLOSER_BELOW_PERCENT && questionsSinceCloser >= ORDINARY_QUESTIONS_BETWEEN;
}
