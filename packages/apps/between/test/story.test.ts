import { AiError } from '@cortex/platform-ai';
import type { Db } from '@cortex/platform-db';
import { beforeEach, describe, expect, it } from 'vitest';
import * as d from '../src/server/discussions';
import { ensureStory, StorySchema, type Story } from '../src/server/story';
import { STORY_MAX_ATTEMPTS } from '../src/server/types';
import { fakeAi } from './fake-ai';
import { freshDb, memoryLog } from './helpers';

const T0 = new Date('2026-12-07T10:00:00Z');
const later = (min: number) => new Date(T0.getTime() + min * 60_000);
const now = () => later(10);
const story: Story = { shared: ['Both agree the trip was booked in November'], differing: [{ topic: 'Notice', a: 'told in October', b: 'learned in November' }], oneSided: [], feelings: { a: ['pressured'], b: ['left out'] } };
const ok = (s: unknown = story) => ({ kind: 'ok' as const, text: JSON.stringify(s) });

let db: Db;
let id: string;
let roundId: string;
const setup = (bLocale: 'pl' | 'en') => {
  db = freshDb();
  const c = d.createDiscussion(db, { userId: 'A', topic: 'Who plans the holidays', locale: 'pl', inviteId: 'inv1', inviteExpiresAt: later(7 * 1440) }, T0);
  id = c.id; roundId = c.roundId;
  d.claimInvite(db, { inviteId: 'inv1', userId: 'B', locale: bLocale }, later(1));
  d.addUserMessage(db, id, 'A', 'a text', later(2));
  d.addUserMessage(db, id, 'B', 'b text', later(3));
  for (const u of ['A', 'B']) { d.askClosing(db, id, u, 'Anything else?', later(5)); d.markDone(db, id, u, later(6)); }
};
const deps = (ai: ReturnType<typeof fakeAi>['ai'], log = memoryLog().log) => ({ db, ai, log });
const input = () => ({ discussionId: id, roundId, now });
const saved = () => d.getView(db, id, 'A').rounds[0]!;

beforeEach(() => setup('pl'));

describe('ensureStory', () => {
  it('writes one story for two pl readers and reveals', async () => {
    const { ai, calls } = fakeAi(() => ok());
    await ensureStory(deps(ai), input());
    expect(calls).toHaveLength(1);
    expect(calls[0]!.input).toMatchObject({ locale: 'pl', safetyText: null, promptKey: 'story', maxOutputTokens: 3000 });
    expect(calls[0]!.input.messages).toEqual([{ role: 'user', content: 'Write the story now.' }]);
    expect(saved().state).toBe('revealed');
    expect(saved().story).toEqual({ pl: story });
  });

  it('writes one story per reader locale', async () => {
    setup('en');
    const { ai, calls } = fakeAi(() => ok());
    await ensureStory(deps(ai), input());
    expect(calls.map((c) => c.input.locale).sort()).toEqual(['en', 'pl']);
    expect(Object.keys(saved().story as object).sort()).toEqual(['en', 'pl']);
  });

  it('counts invalid output as a failed attempt and stays revealing', async () => {
    const { ai } = fakeAi(() => ({ kind: 'ok', text: '{"shared": "x"}' }));
    await ensureStory(deps(ai), input());
    expect(db.prepare('SELECT story_attempts FROM round WHERE id = ?').pluck().get(roundId)).toBe(1);
    expect(saved().state).toBe('revealing');
  });

  it('counts an AiError, logs the final failure without text, and stops after the cap', async () => {
    const { ai, calls } = fakeAi(() => new AiError('unavailable', 'x'));
    const { log, lines } = memoryLog();
    for (let i = 0; i < STORY_MAX_ATTEMPTS + 2; i++) await ensureStory(deps(ai, log), input());
    expect(calls).toHaveLength(STORY_MAX_ATTEMPTS);
    expect(db.prepare('SELECT story_attempts FROM round WHERE id = ?').pluck().get(roundId)).toBe(STORY_MAX_ATTEMPTS);
    expect(lines).toContainEqual({ level: 'error', msg: 'story failed', fields: { roundId, attempts: STORY_MAX_ATTEMPTS } });
  });

  it('shares one in-flight generation between concurrent calls', async () => {
    const { ai, calls } = fakeAi(() => ok());
    await Promise.all([ensureStory(deps(ai), input()), ensureStory(deps(ai), input())]);
    expect(calls).toHaveLength(1);
  });

  it('does nothing when the discussion is closed', async () => {
    d.closeDiscussion(db, id, 'A', later(7));
    const { ai, calls } = fakeAi(() => ok());
    await ensureStory(deps(ai), input());
    expect(calls).toHaveLength(0);
    expect(db.prepare('SELECT story_attempts FROM round WHERE id = ?').pluck().get(roundId)).toBe(0);
  });

  it('stops quietly when the discussion closes while the story is written', async () => {
    const { ai } = fakeAi(() => { d.closeDiscussion(db, id, 'A', later(7)); return ok(); });
    const { log, lines } = memoryLog();
    await ensureStory(deps(ai, log), input());
    expect(db.prepare('SELECT story_attempts FROM round WHERE id = ?').pluck().get(roundId)).toBe(0);
    expect(lines.filter((l) => l.level !== 'info')).toEqual([]);
  });

  it('does nothing when the round is not revealing', async () => {
    d.flagSafety(db, roundId, 'a', 'fear', later(7));
    const { ai, calls } = fakeAi(() => ok());
    await ensureStory(deps(ai), input());
    expect(calls).toHaveLength(0);
  });
});

describe('StorySchema', () => {
  it('is strict', () => {
    expect(StorySchema.safeParse({ ...story, extra: 1 }).success).toBe(false);
    expect(StorySchema.safeParse(story).success).toBe(true);
  });
});
