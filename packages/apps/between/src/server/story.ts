import { AiError, type AppAi } from '@cortex/platform-ai';
import type { Locale, Logger } from '@cortex/platform-core';
import type { Db } from '@cortex/platform-db';
import { z } from 'zod';
import { caseFileSettled, queueCaseFileUpdate } from './casefile-update';
import { readCaseFile, roundContext, saveStory, storyAudience, storyFailed } from './discussions';
import { parseJsonReply } from './json-reply';
import { NEUTRALITY_PREAMBLE, STORY_TASK_LINE } from './prompts';
import { DiscussionError, SIDES, STORY_MAX_ATTEMPTS, type Side } from './types';

const Line = z.string().trim().min(1).max(1000);

export const StorySchema = z.object({
  shared: z.array(Line).max(40),
  differing: z.array(z.object({ topic: Line, a: Line, b: Line }).strict()).max(40),
  oneSided: z.array(z.object({ side: z.enum(['a', 'b']), text: Line }).strict()).max(40),
  feelings: z.object({ a: z.array(Line).max(40), b: z.array(Line).max(40) }).strict(),
}).strict();

export interface Story {
  shared: string[];
  differing: { topic: string; a: string; b: string }[];
  oneSided: { side: Side; text: string }[];
  feelings: { a: string[]; b: string[] };
}

type Deps = { db: Db; ai: AppAi; log: Logger };
const inFlight = new Map<string, Promise<void>>();

export function ensureStory(deps: Deps, input: { discussionId: string; roundId: string; now: () => Date }): Promise<void> {
  const existing = inFlight.get(input.roundId);
  if (existing) return existing;
  const job = generate(deps, input).finally(() => inFlight.delete(input.roundId));
  inFlight.set(input.roundId, job);
  return job;
}

async function generate(deps: Deps, input: { discussionId: string; roundId: string; now: () => Date }): Promise<void> {
  const { log } = deps;
  try {
    await attempt(deps, input);
  } catch (e) {
    log.error('story failed', { roundId: input.roundId, errorName: e instanceof Error ? e.name : 'unknown' });
  }
}

async function attempt(deps: Deps, input: { discussionId: string; roundId: string; now: () => Date }): Promise<void> {
  const { db, ai, log } = deps;
  const { roundId, discussionId } = input;
  const ctx = roundContext(db, roundId);
  if (ctx.closed || ctx.state !== 'revealing' || ctx.storyAttempts >= STORY_MAX_ATTEMPTS) return;

  try {
    const { userId, locales } = storyAudience(db, discussionId);
    for (const side of SIDES) void queueCaseFileUpdate(deps, { roundId, side, now: input.now });
    await caseFileSettled(roundId);
    const caseFile = JSON.stringify(readCaseFile(db, roundId));
    const entries = await Promise.all(locales.map(async (locale) => [locale, await writeStory(ai, userId, locale, caseFile)] as const));
    saveStory(db, roundId, JSON.stringify(Object.fromEntries(entries)), input.now());
  } catch (e) {
    if (e instanceof DiscussionError && e.code === 'closed') {
      log.info('story skipped: discussion closed', { roundId });
      return;
    }
    if (e instanceof DiscussionError && e.code === 'not-active') {
      log.info('story skipped: round not revealing', { roundId });
      return;
    }
    if (e instanceof AiError && (e.code === 'user-quota' || e.code === 'budget')) {
      log.warn('story deferred', { roundId, aiCode: e.code });
      return;
    }
    const attempts = storyFailed(db, roundId);
    if (attempts >= STORY_MAX_ATTEMPTS) log.error('story failed', { roundId, attempts });
    else log.warn('story attempt failed', { roundId, attempts, aiCode: e instanceof AiError ? e.code : undefined });
  }
}

class InvalidStory extends Error {
  constructor() { super('The model returned a story that does not match the schema. It is retried automatically up to the attempt cap.'); }
}

async function writeStory(ai: AppAi, userId: string, locale: Locale, caseFile: string): Promise<Story> {
  const res = await ai.run('story', {
    userId,
    locale,
    system: `${STORY_TASK_LINE}\n\nReader locale: ${locale}\n\nCase file:\n${caseFile}`,
    messages: [{ role: 'user', content: 'Write the story now.' }],
    preamble: NEUTRALITY_PREAMBLE,
    promptKey: 'story',
    safetyText: null,
    maxOutputTokens: 8000,
  });
  const story = res.kind === 'ok' ? parseJsonReply(res.text, StorySchema) : null;
  if (!story) throw new InvalidStory();
  return story;
}
