import { AiError } from '@cortex/platform-ai';
import type { Db } from '@cortex/platform-db';
import { beforeEach, describe, expect, it } from 'vitest';
import { emptyCaseFile } from '../src/server/casefile';
import * as d from '../src/server/discussions';
import { failureCount, interviewTurn } from '../src/server/interview';
import { FALLBACK_QUESTIONS } from '../src/server/prompts';
import { fakeAi } from './fake-ai';
import { freshDb, memoryLog } from './helpers';

const T0 = new Date('2026-12-07T10:00:00Z');
const later = (min: number) => new Date(T0.getTime() + min * 60_000);
const B_TEXT = 'He booked the trip behind my back without asking me anything';

let db: Db;
let id: string;
let roundId: string;
beforeEach(() => {
  db = freshDb();
  const c = d.createDiscussion(db, { userId: 'A', topic: 'Who plans the holidays', locale: 'pl', inviteId: 'inv1', inviteExpiresAt: later(7 * 1440) }, T0);
  id = c.id; roundId = c.roundId;
  d.claimInvite(db, { inviteId: 'inv1', userId: 'B', locale: 'en' }, later(1));
  d.addUserMessage(db, id, 'B', B_TEXT, later(2));
  d.writeCaseFile(db, roundId, {
    ...emptyCaseFile(), version: 1,
    openAreas: [{ forSide: 'a', area: 'AREA-FOR-A' }, { forSide: 'b', area: 'AREA-FOR-B' }],
  }, later(2));
  d.addUserMessage(db, id, 'A', 'I wanted to plan the holidays early', later(3));
});
const run = (ai: ReturnType<typeof fakeAi>['ai'], log = memoryLog().log) => interviewTurn({ db, ai, log }, { discussionId: id, userId: 'A', now: later(4) });
const ok = (text: string) => ({ kind: 'ok' as const, text });

describe('interviewTurn', () => {
  it('never gives the interviewer the other side', async () => {
    const { ai, calls } = fakeAi(() => ok('How was it decided?'));
    await run(ai);
    expect(calls).toHaveLength(1);
    const call = calls[0]!;
    expect(call.task).toBe('interview');
    expect(call.input.system).toContain('AREA-FOR-A');
    expect(call.input.system).not.toContain('AREA-FOR-B');
    expect(call.input.messages.map((m) => m.content)).toEqual(['I wanted to plan the holidays early']);
    expect(JSON.stringify(call.input)).not.toContain('behind my back');
    expect(call.input.promptKey).toBe('interviewer');
    expect(call.input.maxOutputTokens).toBe(4000);
  });

  it('regenerates once on a leak, without a second safety check', async () => {
    const { ai, calls } = fakeAi((_t, _i, n) => ok(n === 1 ? 'Your partner says you booked it?' : 'How was the trip decided?'));
    const r = await run(ai);
    expect(calls).toHaveLength(2);
    expect(calls[1]!.input.safetyText).toBeNull();
    expect(calls[1]!.input.system).toContain('previous question was rejected');
    expect(calls[1]!.input.system).toContain('Ask directly about this person\'s own actions and experience');
    expect(calls[1]!.input.system).toContain('"Have you left?" instead of "Your partner says you left."');
    expect(r.kind === 'question' && r.message.text).toBe('How was the trip decided?');
  });

  it('falls back after two leaks and logs without text', async () => {
    const { ai } = fakeAi(() => ok('So He booked the trip behind my back, right?'));
    const { log, lines } = memoryLog();
    const r = await run(ai, log);
    expect(r.kind === 'question' && FALLBACK_QUESTIONS.pl).toContain(r.kind === 'question' ? r.message.text : '');
    const warn = lines.find((l) => l.msg === 'leak guard fallback');
    expect(warn?.level).toBe('warn');
    expect(JSON.stringify(warn?.fields)).not.toMatch(/booked|back/);
    expect(d.aiTurns(db, roundId, 'a')).toBe(1);
  });

  it('blocks the round on crisis and stores no question', async () => {
    const { ai } = fakeAi(() => ({ kind: 'crisis' }));
    expect(await run(ai)).toEqual({ kind: 'crisis' });
    expect(d.currentRound(db, id).state).toBe('blocked');
    expect(db.prepare("SELECT kind FROM safety_flag WHERE round_id = ? AND side = 'a'").pluck().all(roundId)).toEqual(['crisis']);
    expect(d.aiTurns(db, roundId, 'a')).toBe(0);
  });

  it('rethrows an AI failure, counts it, and uses a fallback on the third try', async () => {
    const { ai, calls } = fakeAi(() => new AiError('unavailable', 'x'));
    await expect(run(ai)).rejects.toBeInstanceOf(AiError);
    expect(failureCount(roundId, 'a')).toBe(1);
    expect(d.ownTranscript(db, roundId, 'a').map((m) => m.role)).toEqual(['user']);
    await expect(run(ai)).rejects.toBeInstanceOf(AiError);
    expect(failureCount(roundId, 'a')).toBe(2);
    const r = await run(ai);
    expect(calls).toHaveLength(2);
    expect(r.kind === 'question' && FALLBACK_QUESTIONS.pl).toContain(r.kind === 'question' ? r.message.text : '');
    expect(failureCount(roundId, 'a')).toBe(0);
  });

  it.each(['user-quota', 'budget'] as const)('rethrows %s without counting it as a failure', async (code) => {
    const { ai } = fakeAi(() => new AiError(code, 'x'));
    for (let i = 0; i < 3; i++) await expect(run(ai)).rejects.toMatchObject({ code });
    expect(failureCount(roundId, 'a')).toBe(0);
  });

  it('counts an unexpected error as a failure', async () => {
    const { ai } = fakeAi(() => new TypeError('boom'));
    await expect(run(ai)).rejects.toBeInstanceOf(TypeError);
    expect(failureCount(roundId, 'a')).toBe(1);
  });

  it('resets the failure count after a success', async () => {
    let fail = true;
    const { ai } = fakeAi(() => (fail ? new AiError('unavailable', 'x') : ok('What happened next?')));
    await expect(run(ai)).rejects.toBeInstanceOf(AiError);
    fail = false;
    await run(ai);
    expect(failureCount(roundId, 'a')).toBe(0);
  });

  it('refuses a round that is not active and a closed discussion', async () => {
    const { ai, calls } = fakeAi(() => ok('Q?'));
    d.closeDiscussion(db, id, 'A', later(5));
    await expect(run(ai)).rejects.toMatchObject({ code: 'closed' });
    expect(calls).toHaveLength(0);
  });

  it('refuses a blocked round with not-active', async () => {
    d.flagSafety(db, roundId, 'b', 'fear', later(5));
    const { ai } = fakeAi(() => ok('Q?'));
    await expect(run(ai)).rejects.toMatchObject({ code: 'not-active' });
  });

  it.each([
    ['closed', () => d.closeDiscussion(db, id, 'A', later(5))],
    ['deleted account', () => d.deleteUserData(db, 'B', later(5))],
  ])('writes nothing when the discussion ends during the AI call (%s)', async (_n, end) => {
    const { ai } = fakeAi(() => { end(); return ok('What happened next?'); });
    await expect(run(ai)).rejects.toMatchObject({ code: 'closed' });
    expect(d.aiTurns(db, roundId, 'a')).toBe(0);
  });

  it('writes no crisis flag when the discussion closed during the AI call', async () => {
    const { ai } = fakeAi(() => { d.closeDiscussion(db, id, 'A', later(5)); return { kind: 'crisis' }; });
    await expect(run(ai)).rejects.toMatchObject({ code: 'closed' });
    expect(db.prepare('SELECT count(*) FROM safety_flag').pluck().get()).toBe(0);
  });

  it('refuses to save when the round stopped being active during the AI call', async () => {
    const { ai } = fakeAi(() => { d.flagSafety(db, roundId, 'b', 'fear', later(5)); return ok('What happened next?'); });
    await expect(run(ai)).rejects.toMatchObject({ code: 'not-active' });
    expect(d.aiTurns(db, roundId, 'a')).toBe(0);
  });
});

describe('bring-closer questions', () => {
  const event = (id: string, side: 'a' | 'b', name: string) => ({ id, name, summary: `s ${id}`, versions: [{ side, facts: `${side}-FACTS-${id}` }], agreement: 'one-sided' as const });
  beforeEach(() => {
    d.writeCaseFile(db, roundId, {
      ...emptyCaseFile(), version: 2,
      events: [event('e1', 'b', 'Saturday party'), event('e2', 'a', 'the call'), event('e3', 'a', 'the drive'), event('e4', 'b', 'Sunday lunch')],
    }, later(3));
  });
  const runCloser = (ai: ReturnType<typeof fakeAi>['ai'], closer: boolean) =>
    interviewTurn({ db, ai, log: memoryLog().log }, { discussionId: id, userId: 'A', now: later(4), closer });
  const closerOf = () => db.prepare("SELECT closer_event FROM message WHERE round_id = ? AND side = 'a' AND role = 'assistant' ORDER BY id").pluck().all(roundId);

  it('asks about the oldest event only the other side told, by its name only', async () => {
    const { ai, calls } = fakeAi(() => ok('What happened at the Saturday party?'));
    const r = await runCloser(ai, true);
    const system = calls[0]!.input.system ?? '';
    expect(system).toContain('"Saturday party"');
    expect(system).not.toMatch(/b-FACTS|Sunday lunch/);
    expect(r.kind === 'question' && r.message.closer).toBe(true);
    expect(closerOf()).toEqual(['e1']);
  });

  it('moves on to the next event and asks an ordinary question once none is left', async () => {
    const { ai, calls } = fakeAi(() => ok('What happened then?'));
    await runCloser(ai, true);
    d.addUserMessage(db, id, 'A', 'We were both there', later(5));
    await runCloser(ai, true);
    d.addUserMessage(db, id, 'A', 'And then we ate', later(6));
    const r = await runCloser(ai, true);
    expect(calls[1]!.input.system).toContain('"Sunday lunch"');
    expect(calls[2]!.input.system).not.toContain('Bring-closer');
    expect(r.kind === 'question' && r.message.closer).toBe(false);
    expect(closerOf()).toEqual(['e1', 'e4', null]);
  });

  it('brings them closer by itself below 50%, at most every 3rd question', async () => {
    d.addAssistantMessage(db, roundId, 'a', 'Q1?', later(3));
    const { ai, calls } = fakeAi(() => ok('What happened then?'));
    await runCloser(ai, false);
    expect(calls[0]!.input.system).not.toContain('Bring-closer');
    d.addUserMessage(db, id, 'A', 'more', later(5));
    await runCloser(ai, false);
    expect(calls[1]!.input.system).toContain('"Saturday party"');
    expect(closerOf()).toEqual([null, null, 'e1']);
  });

  it('does not count a fallback after leaks as a bring-closer question', async () => {
    const { ai } = fakeAi(() => ok('So He booked the trip behind my back, right?'));
    const r = await runCloser(ai, true);
    expect(r.kind === 'question' && r.message.closer).toBe(false);
    expect(closerOf()).toEqual([null]);
  });

  it.each([
    ['copied from the other side', 'trip behind my back without asking'],
    ['an attribution', 'when your partner says you left'],
    ['too short to be a name', 'e'],
    ['longer than 6 words', 'the long evening at the lake house'],
  ])('never hands over a name that is %s, and keeps the full leak check on the question', async (_why, name) => {
    db.prepare("UPDATE case_file SET json = json_set(json, '$.events[0].name', ?, '$.events[3].name', ?) WHERE round_id = ?").run(name, name, roundId);
    const { ai, calls } = fakeAi(() => ok('What happened then?'));
    const r = await runCloser(ai, true);
    expect(calls[0]!.input.system).not.toContain('Bring-closer');
    expect(r.kind === 'question' && r.message.closer).toBe(false);
  });

  it('still checks the whole question, name included, against the other side', async () => {
    const { ai, calls } = fakeAi((_t, _i, n) => ok(n === 1 ? 'At the Saturday party, he booked the trip behind my back?' : 'What happened at the Saturday party?'));
    const r = await runCloser(ai, true);
    expect(calls).toHaveLength(2);
    expect(r.kind === 'question' && r.message.closer).toBe(true);
  });
});
