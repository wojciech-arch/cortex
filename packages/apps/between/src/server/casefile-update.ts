import { AiError, type AppAi } from '@cortex/platform-ai';
import type { Logger } from '@cortex/platform-core';
import type { Db } from '@cortex/platform-db';
import { parseCaseFile, type CaseFile } from './casefile';
import { flagSafety, readCaseFile, roundContext, writeCaseFile } from './discussions';
import { NEUTRALITY_PREAMBLE } from './prompts';
import type { Side } from './types';

interface UpdateInput { discussionId: string; roundId: string; side: Side; userId: string; answer: string; now: () => Date }
type Deps = { db: Db; ai: AppAi; log: Logger };

const chains = new Map<string, Promise<void>>();

/** Serial per round: each update reads the file the previous one wrote. Never rejects, since it runs in the background. */
export function queueCaseFileUpdate(deps: Deps, input: UpdateInput): Promise<void> {
  const previous = chains.get(input.roundId) ?? Promise.resolve();
  const next = previous.then(() => runUpdate(deps, input)).catch((e: unknown) => {
    deps.log.error('case file update failed', { roundId: input.roundId, aiCode: e instanceof AiError ? e.code : undefined });
  });
  chains.set(input.roundId, next);
  void next.then(() => { if (chains.get(input.roundId) === next) chains.delete(input.roundId); });
  return next;
}

/** Resolves once every case file update queued so far for the round has finished. Never rejects. */
export const caseFileSettled = (roundId: string): Promise<void> => chains.get(roundId) ?? Promise.resolve();

async function runUpdate({ db, ai, log }: Deps, input: UpdateInput): Promise<void> {
  const { roundId, side } = input;
  if (roundContext(db, roundId).closed) return;
  const previous = readCaseFile(db, roundId);
  const res = await ai.run('casefile', {
    userId: input.userId,
    locale: 'en',
    system: `${JSON.stringify(previous)}\n\nAnswer from side ${side.toUpperCase()}`,
    messages: [{ role: 'user', content: input.answer }],
    preamble: NEUTRALITY_PREAMBLE,
    promptKey: 'casefile',
    safetyText: null,
    maxOutputTokens: 3000,
  });
  if (res.kind !== 'ok') return;
  const next = parseCaseFile(res.text);
  if (!next || next.version !== previous.version + 1) {
    log.warn('case file update rejected', { roundId });
    return;
  }
  if (!writeCaseFile(db, roundId, next, input.now())) {
    if (!roundContext(db, roundId).closed) log.warn('case file update rejected', { roundId });
    return;
  }
  flagNewSignals(db, roundId, previous, next, input.now());
}

function flagNewSignals(db: Db, roundId: string, previous: CaseFile, next: CaseFile, now: Date): void {
  const known = new Set(previous.safetySignals.map((s) => `${s.side}:${s.kind}`));
  for (const s of next.safetySignals) {
    if (known.has(`${s.side}:${s.kind}`)) continue;
    known.add(`${s.side}:${s.kind}`);
    flagSafety(db, roundId, s.side, s.kind, now);
  }
}
