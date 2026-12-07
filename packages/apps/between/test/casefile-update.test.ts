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
  d.claimInvite(db, { inviteId: 'inv1', userId: 'B', locale: 'pl' }, later(1));
});
const cf = (version: number, extra: Partial<CaseFile> = {}): CaseFile => ({ ...emptyCaseFile(), version, ...extra });
const ok = (c: CaseFile) => ({ kind: 'ok' as const, text: JSON.stringify(c) });
const queue = (ai: ReturnType<typeof fakeAi>['ai'], log = memoryLog().log, side: 'a' | 'b' = 'a', answer = 'ans') =>
  queueCaseFileUpdate({ db, ai, log }, { discussionId: id, roundId, side, userId: side === 'a' ? 'A' : 'B', answer, now });

describe('queueCaseFileUpdate', () => {
  it('saves a valid next version and feeds the previous file into the prompt', async () => {
    d.writeCaseFile(db, roundId, cf(1, { openAreas: [{ forSide: 'a', area: 'PREV-AREA' }] }), later(2));
    const { ai, calls } = fakeAi(() => ok(cf(2)));
    await queue(ai, undefined, 'a', 'my answer');
    expect(d.readCaseFile(db, roundId).version).toBe(2);
    const c = calls[0]!;
    expect(c.input.system).toContain('PREV-AREA');
    expect(c.input.system).toContain('Answer from side A');
    expect(c.input.messages).toEqual([{ role: 'user', content: 'my answer' }]);
    expect(c.input.safetyText).toBeNull();
    expect(c.input.promptKey).toBe('casefile');
    expect(c.input.maxOutputTokens).toBe(8000);
  });

  it('keeps the previous version on invalid output and warns without text', async () => {
    d.writeCaseFile(db, roundId, cf(1), later(2));
    const { ai } = fakeAi(() => ({ kind: 'ok', text: 'not json' }));
    const { log, lines } = memoryLog();
    await queue(ai, log);
    expect(d.readCaseFile(db, roundId).version).toBe(1);
    expect(lines).toContainEqual({ level: 'warn', msg: 'case file update rejected', fields: { roundId } });
  });

  it('rejects a reply whose version is not previous + 1', async () => {
    const { ai } = fakeAi(() => ok(cf(5)));
    const { log, lines } = memoryLog();
    await queue(ai, log);
    expect(d.readCaseFile(db, roundId).version).toBe(0);
    expect(lines.some((l) => l.msg === 'case file update rejected')).toBe(true);
  });

  it('runs concurrent updates one after the other', async () => {
    const { ai, calls } = fakeAi((_t, _i, n) => ok(cf(n)));
    const p1 = queue(ai, undefined, 'a', 'one');
    const p2 = queue(ai, undefined, 'b', 'two');
    await Promise.all([p1, p2]);
    expect(calls).toHaveLength(2);
    expect(JSON.parse(calls[1]!.input.system.split('\n\n')[0]!).version).toBe(1);
    expect(d.readCaseFile(db, roundId).version).toBe(2);
  });

  it('flags a new safety signal and blocks the round', async () => {
    const { ai } = fakeAi(() => ok(cf(1, { safetySignals: [{ side: 'b', kind: 'violence' }] })));
    await queue(ai, undefined, 'b');
    expect(d.currentRound(db, id).state).toBe('blocked');
    expect(db.prepare('SELECT side, kind FROM safety_flag WHERE round_id = ?').all(roundId)).toEqual([{ side: 'b', kind: 'violence' }]);
  });

  it('flags the side that answered, whatever side the model tagged', async () => {
    const { ai } = fakeAi(() => ok(cf(1, { safetySignals: [{ side: 'a', kind: 'violence' }] })));
    await queue(ai, undefined, 'b');
    expect(db.prepare('SELECT side, kind FROM safety_flag WHERE round_id = ?').all(roundId)).toEqual([{ side: 'b', kind: 'violence' }]);
    expect(d.getView(db, id, 'B').disclosedBySelf).toBe(true);
    expect(d.getView(db, id, 'A').disclosedBySelf).toBe(false);
  });

  it('does not re-flag a signal already in the previous file', async () => {
    d.writeCaseFile(db, roundId, cf(1, { safetySignals: [{ side: 'b', kind: 'fear' }] }), later(2));
    const { ai } = fakeAi(() => ok(cf(2, { safetySignals: [{ side: 'b', kind: 'fear' }] })));
    await queue(ai, undefined, 'b');
    expect(db.prepare('SELECT count(*) FROM safety_flag').pluck().get()).toBe(0);
  });

  it('catches an AiError, logs the code, and never rejects', async () => {
    const { ai } = fakeAi(() => new AiError('budget', 'x'));
    const { log, lines } = memoryLog();
    await expect(queue(ai, log)).resolves.toBeUndefined();
    expect(lines).toContainEqual({ level: 'error', msg: 'case file update failed', fields: { roundId, aiCode: 'budget' } });
    await expect(queue(fakeAi(() => new Error('boom')).ai, log)).resolves.toBeUndefined();
  });

  it('skips quietly when the discussion is closed', async () => {
    d.closeDiscussion(db, id, 'A', later(3));
    const { ai } = fakeAi(() => ok(cf(1)));
    const { log, lines } = memoryLog();
    await queue(ai, log);
    expect(lines.filter((l) => l.level !== 'info')).toEqual([]);
    expect(d.readCaseFile(db, roundId).version).toBe(0);
  });
});
