import { AiError } from '@cortex/platform-ai';
import type { Db } from '@cortex/platform-db';
import { beforeEach, describe, expect, it } from 'vitest';
import * as d from '../src/server/discussions';
import { queueCaseFileUpdate } from '../src/server/casefile-update';
import { emptyCaseFile } from '../src/server/casefile';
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
  const a = d.addUserMessage(db, id, 'A', 'a text', later(2)).messageId;
  const b = d.addUserMessage(db, id, 'B', 'b text', later(3)).messageId;
  d.writeCaseFile(db, roundId, { ...emptyCaseFile(), version: 1 }, later(4), { side: 'a', through: a });
  d.writeCaseFile(db, roundId, { ...emptyCaseFile(), version: 2 }, later(4), { side: 'b', through: b });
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
    expect(calls[0]!.input).toMatchObject({ locale: 'pl', safetyText: null, promptKey: 'story', maxOutputTokens: 8000 });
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

describe('ensureStory robustness', () => {
  it('waits for an in-flight case file update before reading the file', async () => {
    let release: () => void = () => {};
    const gate = new Promise<void>((r) => { release = r; });
    const cfAi = { run: async () => { await gate; return { kind: 'ok' as const, text: JSON.stringify({ ...emptyCaseFile(), version: 1, openAreas: [{ forSide: 'a', area: 'UPDATED-MARK' }] }) }; } };
    db.prepare("INSERT INTO message (round_id, side, role, text, created_at) VALUES (?, 'a', 'user', 'late answer', ?)").run(roundId, later(7).toISOString());
    const pending = queueCaseFileUpdate(deps(cfAi), { roundId, side: 'a', now });
    const { ai, calls } = fakeAi(() => ok());
    const story = ensureStory(deps(ai), input());
    release();
    await Promise.all([pending, story]);
    expect(calls[0]!.input.system).toContain('UPDATED-MARK');
  });

  it('folds answers a failed case file update missed before it writes the story', async () => {
    db.prepare("INSERT INTO message (round_id, side, role, text, created_at) VALUES (?, 'b', 'user', 'MISSED-ANSWER', ?)").run(roundId, later(7).toISOString());
    const { ai, calls } = fakeAi((task) => (task === 'casefile'
      ? { kind: 'ok', text: JSON.stringify({ ...emptyCaseFile(), version: 9, openAreas: [{ forSide: 'b', area: 'CAUGHT-UP' }] }) }
      : ok()));
    await ensureStory(deps(ai), input());
    expect(calls.map((c) => c.task)).toEqual(['casefile', 'story']);
    expect(calls[0]!.input.messages[0]!.content).toContain('MISSED-ANSWER');
    expect(calls[1]!.input.system).toContain('CAUGHT-UP');
  });

  it.each(['user-quota', 'budget'] as const)('defers on %s without counting an attempt', async (code) => {
    const { ai } = fakeAi(() => new AiError(code, 'x'));
    const { log, lines } = memoryLog();
    await ensureStory(deps(ai, log), input());
    expect(db.prepare('SELECT story_attempts FROM round WHERE id = ?').pluck().get(roundId)).toBe(0);
    expect(lines).toContainEqual({ level: 'warn', msg: 'story deferred', fields: { roundId, aiCode: code } });
  });

  it('resolves on an unknown round and logs without text', async () => {
    const { ai } = fakeAi(() => ok());
    const { log, lines } = memoryLog();
    await expect(ensureStory(deps(ai, log), { discussionId: 'nope', roundId: 'nope', now })).resolves.toBeUndefined();
    expect(lines.some((l) => l.level === 'error' && l.msg === 'story failed' && l.fields?.errorName === 'DiscussionError')).toBe(true);
  });

  it('logs a skip when the round is no longer revealing at save time', async () => {
    const { ai } = fakeAi(() => { d.flagSafety(db, roundId, 'a', 'fear', later(8)); return ok(); });
    const { log, lines } = memoryLog();
    await expect(ensureStory(deps(ai, log), input())).resolves.toBeUndefined();
    expect(lines).toContainEqual({ level: 'info', msg: 'story skipped: round not revealing', fields: { roundId } });
  });
});

describe('StorySchema', () => {
  it('is strict', () => {
    expect(StorySchema.safeParse({ ...story, extra: 1 }).success).toBe(false);
    expect(StorySchema.safeParse(story).success).toBe(true);
  });
});
