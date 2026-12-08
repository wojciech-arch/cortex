import { AiError, type AiRunResult, type AppAi } from '@cortex/platform-ai';
import type { Logger } from '@cortex/platform-core';
import type { Db } from '@cortex/platform-db';
import { projectForSide } from './casefile';
import { autoCloserDue, pickCloserEvent, sameEventsPercent } from './closeness';
import {
  addAssistantMessageGuarded, aiTurns, closerAsked, currentRound, flagCrisisGuarded, otherSideUserTexts, ownTranscript, participantOf,
  previousStories, questionsSinceCloser, readCaseFile, roundContext, type TranscriptMessage,
} from './discussions';
import { isLeak } from './leak-guard';
import { FALLBACK_QUESTIONS, NEUTRALITY_PREAMBLE } from './prompts';
import { DiscussionError, type Side } from './types';

export type InterviewResult = { kind: 'question'; message: TranscriptMessage } | { kind: 'crisis' };

const MAX_FAILURES_BEFORE_FALLBACK = 2;
const failures = new Map<string, number>();
const key = (roundId: string, side: Side) => `${roundId}:${side}`;
export const failureCount = (roundId: string, side: Side): number => failures.get(key(roundId, side)) ?? 0;

const REJECTED = 'Your previous question was rejected because it hinted at the other person. Ask directly about this person\'s own actions and experience: "Have you left?" instead of "Your partner says you left."';

/** The one exception to "never hint at the other person": the bare name of an event, so the two talk about the same things. */
const closerInstruction = (name: string): string =>
  `Bring-closer question: ask this person directly about "${name}": what they did, saw or heard there. Name it only with these words; do not say who mentioned it and add no detail about it.`;

/** The event name is allowed to appear, so only the rest of the question is checked against the other side's words. */
const leaks = (text: string, otherTexts: string[], name: string | null): boolean =>
  isLeak(name === null ? text : text.split(name).join(' '), otherTexts);

export function interviewSystem(topic: string, areas: string[], stories: string[]): string {
  return [
    `Topic: ${topic}`,
    areas.length ? `Areas to explore:\n${areas.map((a) => `- ${a}`).join('\n')}` : 'Areas to explore: none yet; ask about what happened.',
    stories.length ? `Earlier rounds' shared stories (both people have seen these):\n${stories.join('\n')}` : '',
  ].filter(Boolean).join('\n\n');
}

export async function interviewTurn(
  deps: { db: Db; ai: AppAi; log: Logger },
  input: { discussionId: string; userId: string; now: Date; closer?: boolean },
): Promise<InterviewResult> {
  const { db, ai, log } = deps;
  const { discussionId, userId, now } = input;
  const me = participantOf(db, discussionId, userId);
  const round = currentRound(db, discussionId);
  const ctx = roundContext(db, round.id);
  if (ctx.closed) throw new DiscussionError('closed', 'This discussion was closed. Start a new discussion if you want to continue.');
  if (round.state !== 'active') throw new DiscussionError('not-active', 'This round is no longer taking answers. Reload the discussion to see where it stands.');

  const save = (text: string, closerEvent: string | null = null): InterviewResult => {
    failures.delete(key(round.id, me.side));
    return { kind: 'question', message: addAssistantMessageGuarded(db, round.id, me.side, text, now, closerEvent) };
  };
  const fallback = (): string => {
    const options = FALLBACK_QUESTIONS[me.locale];
    return options[aiTurns(db, round.id, me.side) % options.length]!;
  };

  if (failureCount(round.id, me.side) >= MAX_FAILURES_BEFORE_FALLBACK) return save(fallback());

  const caseFile = readCaseFile(db, round.id);
  const candidate = pickCloserEvent(caseFile, me.side, closerAsked(db, round.id, me.side));
  const target = candidate && (input.closer === true || autoCloserDue(sameEventsPercent(caseFile), questionsSinceCloser(db, round.id, me.side)))
    ? candidate : null;
  const base = interviewSystem(ctx.topic, projectForSide(caseFile, me.side).areas, previousStories(db, discussionId, round.n));
  const system = target ? `${base}\n\n${closerInstruction(target.name)}` : base;
  const name = target?.name ?? null;
  const messages = ownTranscript(db, round.id, me.side).map((m) => ({ role: m.role, content: m.text }));
  const ask = async (extra: { system: string; safetyText?: null }): Promise<AiRunResult> => {
    try {
      return await ai.run('interview', {
        userId, locale: me.locale, messages, preamble: NEUTRALITY_PREAMBLE, promptKey: 'interviewer', maxOutputTokens: 4000, ...extra,
      });
    } catch (e) {
      // Only a model outage earns the fallback question; a quota or budget limit must reach the user, not be hidden.
      const outage = !(e instanceof AiError) || e.code === 'unavailable';
      if (outage) failures.set(key(round.id, me.side), failureCount(round.id, me.side) + 1);
      throw e;
    }
  };
  const crisis = (): InterviewResult => { flagCrisisGuarded(db, round.id, me.side, now); return { kind: 'crisis' }; };

  const first = await ask({ system });
  if (first.kind === 'crisis') return crisis();
  const otherTexts = otherSideUserTexts(db, discussionId, me.side);
  if (!leaks(first.text, otherTexts, name)) return save(first.text.trim(), target?.id ?? null);

  const second = await ask({ system: `${system}\n\n${REJECTED}`, safetyText: null });
  if (second.kind === 'crisis') return crisis();
  if (!leaks(second.text, otherTexts, name)) return save(second.text.trim(), target?.id ?? null);

  log.warn('leak guard fallback', { discussionId, side: me.side });
  return save(fallback());
}
