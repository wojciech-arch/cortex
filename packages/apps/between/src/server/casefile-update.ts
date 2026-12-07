import { AiError, type AppAi } from '@cortex/platform-ai';
import type { Logger } from '@cortex/platform-core';
import type { Db } from '@cortex/platform-db';
import { parseCaseFile, type CaseFile } from './casefile';
import { flagSafety, foldedThrough, ownTranscript, participantBySide, readCaseFile, roundContext, writeCaseFile } from './discussions';
import { CASEFILE_TASK_LINE, NEUTRALITY_PREAMBLE } from './prompts';
import type { Side } from './types';

interface UpdateInput { roundId: string; side: Side; now: () => Date }
type Deps = { db: Db; ai: AppAi; log: Logger };
interface Unfolded { id: number; question: string | null; answer: string }

const chains = new Map<string, Promise<void>>();

/**
 * Serial per round: each update reads the file the previous one wrote. Each run folds every answer of the side not yet
 * in the file, so an update lost to a failure or a restart is caught up by the next one. Never rejects, since it runs in the background.
 */
export function queueCaseFileUpdate(deps: Deps, input: UpdateInput): Promise<void> {
  const previous = chains.get(input.roundId) ?? Promise.resolve();
  const next = previous.then(() => runUpdate(deps, input)).catch((e: unknown) => {
    deps.log.error('case file update failed', {
      roundId: input.roundId, aiCode: e instanceof AiError ? e.code : undefined, errorName: e instanceof Error ? e.name : 'unknown',
    });
  });
  chains.set(input.roundId, next);
  void next.then(() => { if (chains.get(input.roundId) === next) chains.delete(input.roundId); });
  return next;
}

/** Resolves once every case file update queued so far for the round has finished. Never rejects. */
export const caseFileSettled = (roundId: string): Promise<void> => chains.get(roundId) ?? Promise.resolve();

function unfoldedAnswers(db: Db, roundId: string, side: Side): Unfolded[] {
  const after = foldedThrough(db, roundId, side);
  const transcript = ownTranscript(db, roundId, side);
  return transcript.flatMap((m, i) => {
    if (m.role !== 'user' || m.id <= after) return [];
    const before = transcript[i - 1];
    return [{ id: m.id, question: before?.role === 'assistant' ? before.text : null, answer: m.text }];
  });
}

const answersText = (side: Side, items: Unfolded[]): string => [
  `New answers from side ${side.toUpperCase()}, each after the question it replies to:`,
  ...items.map((u) => (u.question === null ? `Answer: ${u.answer}` : `Question: ${u.question}\nAnswer: ${u.answer}`)),
].join('\n\n');

async function runUpdate({ db, ai, log }: Deps, input: UpdateInput): Promise<void> {
  const { roundId, side } = input;
  const ctx = roundContext(db, roundId);
  if (ctx.closed || (ctx.state !== 'active' && ctx.state !== 'revealing')) return;
  const items = unfoldedAnswers(db, roundId, side);
  const last = items.at(-1);
  if (!last) return;
  const who = participantBySide(db, ctx.discussionId, side);
  if (!who) return;
  const previous = readCaseFile(db, roundId);
  const res = await ai.run('casefile', {
    userId: who.userId,
    locale: who.locale,
    system: `${CASEFILE_TASK_LINE}\n\nThe new answers come from side ${side.toUpperCase()}.\n\nCurrent case file (JSON):\n${JSON.stringify(previous)}`,
    messages: [{ role: 'user', content: answersText(side, items) }],
    preamble: NEUTRALITY_PREAMBLE,
    promptKey: 'casefile',
    safetyText: null,
    maxOutputTokens: 8000,
  });
  if (res.kind !== 'ok') return;
  const parsed = parseCaseFile(res.text);
  if (!parsed) {
    log.warn('case file update rejected', { roundId });
    return;
  }
  const next: CaseFile = { ...parsed, version: previous.version + 1 };
  if (!writeCaseFile(db, roundId, next, input.now(), { side, through: last.id })) {
    if (!roundContext(db, roundId).closed) log.warn('case file update rejected', { roundId });
    return;
  }
  flagNewSignals(db, roundId, side, previous, next, input.now());
}

/** The model's `side` is not trusted: a signal is attributed to the side whose answer produced it, so the accused never sees the support panel. */
function flagNewSignals(db: Db, roundId: string, side: Side, previous: CaseFile, next: CaseFile, now: Date): void {
  const known = new Set(previous.safetySignals.map((s) => `${s.side}:${s.kind}`));
  const kinds = new Set(next.safetySignals.filter((s) => !known.has(`${s.side}:${s.kind}`)).map((s) => s.kind));
  for (const kind of kinds) flagSafety(db, roundId, side, kind, now);
}
