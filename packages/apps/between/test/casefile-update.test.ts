import { AiError } from '@cortex/platform-ai';
import type { Db } from '@cortex/platform-db';
import { beforeEach, describe, expect, it } from 'vitest';
import { emptyCaseFile, type CaseFile } from '../src/server/casefile';
import { queueCaseFileUpdate } from '../src/server/casefile-update';
import * as d from '../src/server/discussions';
import { fakeAi } from './fake-ai';
import { freshDb, memoryLog } from './helpers';

const T0 = new Date('2026-12-07T10:00:00Z');
const later = (min: number) => new Date(T0.getTime() + min * 60_000);
const now = () => later(5);

let db: Db;
let id: string;
let roundId: string;
beforeEach(() => {
  db = freshDb();
  const c = d.createDiscussion(db, { userId: 'A', topic: 'Who plans the holidays', locale: 'pl', inviteId: 'inv1', inviteExpiresAt: later(7 * 1440) }, T0);
  id = c.id; roundId = c.roundId;
  d.claimInvite(db, { inviteId: 'inv1', userId: 'B', locale: 'en' }, later(1));
});
const cf = (version: number, extra: Partial<CaseFile> = {}): CaseFile => ({ ...emptyCaseFile(), version, ...extra });
const ok = (c: CaseFile) => ({ kind: 'ok' as const, text: JSON.stringify(c) });
const answer = (side: 'a' | 'b', text = 'ans') => d.addUserMessage(db, id, side === 'a' ? 'A' : 'B', text, later(2)).messageId;
const ask = (side: 'a' | 'b', text: string) => d.addAssistantMessage(db, roundId, side, text, later(2));
const queue = (ai: ReturnType<typeof fakeAi>['ai'], log = memoryLog().log, side: 'a' | 'b' = 'a') =>
  queueCaseFileUpdate({ db, ai, log }, { roundId, side, now });
const folded = (side: 'a' | 'b') => db.prepare(`SELECT folded_through_${side} FROM case_file WHERE round_id = ?`).pluck().get(roundId);

describe('queueCaseFileUpdate', () => {
  it('saves the next version and feeds the previous file and the answer into the prompt', async () => {
    d.writeCaseFile(db, roundId, cf(1, { openAreas: [{ forSide: 'a', area: 'PREV-AREA' }] }), later(2));
    answer('a', 'my answer');
    const { ai, calls } = fakeAi(() => ok(cf(2)));
    await queue(ai, undefined, 'a');
    expect(d.readCaseFile(db, roundId).version).toBe(2);
    const c = calls[0]!;
    expect(c.input.system).toContain('PREV-AREA');
    expect(c.input.system).toContain('side A');
    expect(c.input.messages).toHaveLength(1);
    expect(c.input.messages[0]!.content).toContain('my answer');
    expect(c.input.safetyText).toBeNull();
    expect(c.input.promptKey).toBe('casefile');
    expect(c.input.maxOutputTokens).toBe(8000);
  });

  it('runs as the answering participant, in their locale', async () => {
    answer('b');
    const { ai, calls } = fakeAi(() => ok(cf(1)));
    await queue(ai, undefined, 'b');
    expect(calls[0]!.input).toMatchObject({ userId: 'B', locale: 'en' });
  });

  it('gives the model the question each answer replied to', async () => {
    answer('a', 'first answer');
    ask('a', 'QUESTION-ONE?');
    answer('a', 'second answer');
    const { ai, calls } = fakeAi(() => ok(cf(1)));
    await queue(ai);
    const text = calls[0]!.input.messages[0]!.content;
    expect(text.indexOf('first answer')).toBeLessThan(text.indexOf('QUESTION-ONE?'));
    expect(text.indexOf('QUESTION-ONE?')).toBeLessThan(text.indexOf('second answer'));
  });

  it('folds every answer missed by an earlier failure, then only new ones', async () => {
    answer('a', 'LOST-ANSWER');
    await queue(fakeAi(() => new AiError('unavailable', 'x')).ai);
    expect(d.readCaseFile(db, roundId).version).toBe(0);
    const second = answer('a', 'NEXT-ANSWER');
    const { ai, calls } = fakeAi((_t, _i, n) => ok(cf(n)));
    await queue(ai);
    expect(calls[0]!.input.messages[0]!.content).toContain('LOST-ANSWER');
    expect(calls[0]!.input.messages[0]!.content).toContain('NEXT-ANSWER');
    expect(folded('a')).toBe(second);
    answer('a', 'THIRD-ANSWER');
    await queue(ai);
    expect(calls[1]!.input.messages[0]!.content).not.toContain('NEXT-ANSWER');
    expect(calls[1]!.input.messages[0]!.content).toContain('THIRD-ANSWER');
  });

  it('keeps each side\'s fold point apart', async () => {
    answer('a', 'A-FIRST');
    const bFirst = answer('b', 'B-FIRST');
    answer('a', 'A-SECOND');
    const { ai, calls } = fakeAi((_t, _i, n) => ok(cf(n)));
    await queue(ai, undefined, 'a');
    await queue(ai, undefined, 'b');
    expect(calls[1]!.input.messages[0]!.content).toContain('B-FIRST');
    expect(calls[1]!.input.messages[0]!.content).not.toContain('A-');
    expect(folded('b')).toBe(bFirst);
  });

  it('makes no AI call when there is nothing new to fold', async () => {
    const { ai, calls } = fakeAi(() => ok(cf(1)));
    await queue(ai);
    answer('a');
    await queue(ai);
    await queue(ai);
    expect(calls).toHaveLength(1);
  });

  it('keeps the previous version on invalid output and warns without text', async () => {
    d.writeCaseFile(db, roundId, cf(1), later(2));
    answer('a');
    const { ai } = fakeAi(() => ({ kind: 'ok', text: 'not json' }));
    const { log, lines } = memoryLog();
    await queue(ai, log);
    expect(d.readCaseFile(db, roundId).version).toBe(1);
    expect(lines).toContainEqual({ level: 'warn', msg: 'case file update rejected', fields: { roundId } });
  });

  it.each([5, 0])('sets the version itself when the model returns version %i', async (v) => {
    d.writeCaseFile(db, roundId, cf(1), later(2));
    answer('a');
    await queue(fakeAi(() => ok(cf(v, { openAreas: [{ forSide: 'a', area: 'NEW-AREA' }] }))).ai);
    expect(d.readCaseFile(db, roundId)).toMatchObject({ version: 2, openAreas: [{ forSide: 'a', area: 'NEW-AREA' }] });
  });

  it('runs concurrent updates one after the other', async () => {
    answer('a', 'one');
    answer('b', 'two');
    const { ai, calls } = fakeAi((_t, _i, n) => ok(cf(n)));
    const p1 = queue(ai, undefined, 'a');
    const p2 = queue(ai, undefined, 'b');
    await Promise.all([p1, p2]);
    expect(calls).toHaveLength(2);
    expect(calls[1]!.input.system).toContain('"version":1');
    expect(d.readCaseFile(db, roundId).version).toBe(2);
  });

  it('flags a new safety signal and blocks the round', async () => {
    answer('b');
    const { ai } = fakeAi(() => ok(cf(1, { safetySignals: [{ side: 'b', kind: 'violence' }] })));
    await queue(ai, undefined, 'b');
    expect(d.currentRound(db, id).state).toBe('blocked');
    expect(db.prepare('SELECT side, kind FROM safety_flag WHERE round_id = ?').all(roundId)).toEqual([{ side: 'b', kind: 'violence' }]);
  });

  it('flags the side that answered, whatever side the model tagged', async () => {
    answer('b');
    const { ai } = fakeAi(() => ok(cf(1, { safetySignals: [{ side: 'a', kind: 'violence' }] })));
    await queue(ai, undefined, 'b');
    expect(db.prepare('SELECT side, kind FROM safety_flag WHERE round_id = ?').all(roundId)).toEqual([{ side: 'b', kind: 'violence' }]);
    expect(d.getView(db, id, 'B').disclosedBySelf).toBe(true);
    expect(d.getView(db, id, 'A').disclosedBySelf).toBe(false);
  });

  it('does not re-flag a signal already in the previous file', async () => {
    d.writeCaseFile(db, roundId, cf(1, { safetySignals: [{ side: 'b', kind: 'fear' }] }), later(2));
    answer('b');
    const { ai } = fakeAi(() => ok(cf(2, { safetySignals: [{ side: 'b', kind: 'fear' }] })));
    await queue(ai, undefined, 'b');
    expect(db.prepare('SELECT count(*) FROM safety_flag').pluck().get()).toBe(0);
  });

  it('catches an AiError, logs the code and error name, and never rejects', async () => {
    answer('a');
    const { ai } = fakeAi(() => new AiError('budget', 'x'));
    const { log, lines } = memoryLog();
    await expect(queue(ai, log)).resolves.toBeUndefined();
    expect(lines).toContainEqual({ level: 'error', msg: 'case file update failed', fields: { roundId, aiCode: 'budget', errorName: 'AiError' } });
    await expect(queue(fakeAi(() => new TypeError('boom')).ai, log)).resolves.toBeUndefined();
    expect(lines).toContainEqual({ level: 'error', msg: 'case file update failed', fields: { roundId, aiCode: undefined, errorName: 'TypeError' } });
  });

  it('skips quietly when the discussion is closed', async () => {
    answer('a');
    d.closeDiscussion(db, id, 'A', later(3));
    const { ai, calls } = fakeAi(() => ok(cf(1)));
    const { log, lines } = memoryLog();
    await queue(ai, log);
    expect(lines.filter((l) => l.level !== 'info')).toEqual([]);
    expect(calls).toHaveLength(0);
    expect(d.readCaseFile(db, roundId).version).toBe(0);
  });

  it('makes no AI call once the round is blocked', async () => {
    answer('a');
    d.flagSafety(db, roundId, 'b', 'fear', later(3));
    const { ai, calls } = fakeAi(() => ok(cf(1)));
    await queue(ai);
    expect(calls).toHaveLength(0);
  });

  it('still folds while the story is pending, so the story sees the last answer', async () => {
    answer('a');
    for (const u of ['A', 'B']) { d.askClosing(db, id, u, 'Anything else?', later(3)); d.markDone(db, id, u, later(4)); }
    expect(d.currentRound(db, id).state).toBe('revealing');
    const { ai, calls } = fakeAi(() => ok(cf(1)));
    await queue(ai);
    expect(calls).toHaveLength(1);
    expect(d.readCaseFile(db, roundId).version).toBe(1);
  });
});
