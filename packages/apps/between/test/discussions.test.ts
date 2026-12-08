import { beforeEach, describe, expect, it } from 'vitest';
import type { Db } from '@cortex/platform-db';
import * as d from '../src/server/discussions';
import { DiscussionError } from '../src/server/types';
import { freshDb } from './helpers';

const T0 = new Date('2026-12-07T10:00:00Z');
const later = (min: number) => new Date(T0.getTime() + min * 60_000);
const code = (fn: () => unknown) => { try { fn(); } catch (e) { if (e instanceof DiscussionError) return e.code; throw e; } return 'no-error'; };

let db: Db;
let id: string;
beforeEach(() => {
  db = freshDb();
  id = d.createDiscussion(db, { userId: 'A', topic: 'Who plans the holidays', locale: 'pl', inviteId: 'inv1', inviteExpiresAt: later(7 * 1440) }, T0).id;
});
const join = () => d.claimInvite(db, { inviteId: 'inv1', userId: 'B', locale: 'en' }, later(1));
const finish = (u: string) => { d.askClosing(db, id, u, 'Anything else?', later(5)); return d.markDone(db, id, u, later(6)); };

describe('invites', () => {
  it('lets B join once and moves the discussion to active', () => {
    expect(join()).toEqual({ discussionId: id });
    expect(d.getView(db, id, 'B').state).toBe('active');
    expect(code(() => d.claimInvite(db, { inviteId: 'inv1', userId: 'C', locale: 'pl' }, later(2)))).toBe('invite-used');
  });
  it('lets B open their own used link again and land in the discussion', () => {
    join();
    expect(d.claimInvite(db, { inviteId: 'inv1', userId: 'B', locale: 'en' }, later(2))).toEqual({ discussionId: id });
    expect(d.claimInvite(db, { inviteId: 'inv1', userId: 'B', locale: 'en' }, later(8 * 1440))).toEqual({ discussionId: id });
    expect(code(() => d.claimInvite(db, { inviteId: 'inv1', userId: 'A', locale: 'pl' }, later(2)))).toBe('invite-used');
  });
  it('refuses the creator, expired and unknown invites', () => {
    expect(code(() => d.claimInvite(db, { inviteId: 'inv1', userId: 'A', locale: 'pl' }, later(1)))).toBe('invite-own');
    expect(code(() => d.claimInvite(db, { inviteId: 'inv1', userId: 'B', locale: 'pl' }, later(8 * 1440)))).toBe('invite-expired');
    expect(code(() => d.claimInvite(db, { inviteId: null, userId: 'B', locale: 'pl' }, later(1)))).toBe('invite-invalid');
  });
  it('closing revokes the invites still waiting and returns their ids', () => {
    expect(d.closeDiscussion(db, id, 'A', later(2))).toEqual({ revokedInviteIds: ['inv1'] });
    expect(db.prepare('SELECT revoked_at FROM invite WHERE id = ?').pluck().get('inv1')).toBe(later(2).toISOString());
    expect(code(() => d.claimInvite(db, { inviteId: 'inv1', userId: 'B', locale: 'pl' }, later(3)))).toBe('invite-invalid');
  });
  it('closing after the other person joined revokes nothing', () => {
    join();
    expect(d.closeDiscussion(db, id, 'A', later(2))).toEqual({ revokedInviteIds: [] });
  });
  it('revokes every open invite of a user who leaves, before their rows go', () => {
    d.createDiscussion(db, { userId: 'A', topic: 'Second topic', locale: 'pl', inviteId: 'inv2', inviteExpiresAt: later(7 * 1440) }, T0);
    d.claimInvite(db, { inviteId: 'inv2', userId: 'B', locale: 'pl' }, later(1));
    expect(d.revokeOpenInvitesOf(db, 'A', later(2)).sort()).toEqual(['inv1']);
    expect(db.prepare('SELECT revoked_at FROM invite WHERE id = ?').pluck().get('inv1')).toBe(later(2).toISOString());
    expect(db.prepare('SELECT revoked_at FROM invite WHERE id = ?').pluck().get('inv2')).toBeNull();
  });
  it('replacing an invite revokes the old one', () => {
    expect(d.replaceInvite(db, id, 'A', { id: 'inv2', expiresAt: later(7 * 1440) }, later(1))).toEqual({ revokedId: 'inv1' });
    expect(code(() => d.claimInvite(db, { inviteId: 'inv1', userId: 'B', locale: 'pl' }, later(2)))).toBe('invite-invalid');
    expect(d.currentInviteId(db, id, 'A')).toBe('inv2');
    expect(code(() => d.currentInviteId(db, id, 'B'))).toBe('not-found');
  });
});

describe('read rule', () => {
  it('hides the other side until the round is revealed, then shows both', () => {
    join();
    d.addUserMessage(db, id, 'A', 'A secret', later(2));
    d.addUserMessage(db, id, 'B', 'B secret', later(3));
    expect(d.getView(db, id, 'B').rounds[0]?.messages.map((m) => m.text)).toEqual(['B secret']);
    expect(JSON.stringify(d.getView(db, id, 'B'))).not.toContain('A secret');
    finish('A');
    const r = finish('B');
    expect(r.bothDone).toBe(true);
    expect(JSON.stringify(d.getView(db, id, 'B'))).not.toContain('A secret'); // revealing, not revealed
    d.saveStory(db, r.roundId, JSON.stringify({ pl: { shared: [] } }), later(7));
    const shown = d.getView(db, id, 'B').rounds[0]?.messages ?? [];
    expect(shown.filter((m) => m.role === 'user').map((m) => m.text)).toEqual(['A secret', 'B secret']);
    expect(shown.filter((m) => m.role === 'assistant').map((m) => m.side)).toEqual(['a', 'b']);
  });
  it('a non-participant gets not-found', () => {
    expect(code(() => d.getView(db, id, 'C'))).toBe('not-found');
  });
});

describe('done and reveal', () => {
  beforeEach(() => { join(); });
  it('needs the closing question first', () => {
    expect(code(() => d.markDone(db, id, 'A', later(2)))).toBe('closing-first');
  });
  it('only the second done reveals, exactly once', () => {
    expect(finish('A').bothDone).toBe(false);
    expect(finish('B').bothDone).toBe(true);
    expect(d.currentRound(db, id).state).toBe('revealing');
  });
  it('undo works until the other side is done', () => {
    finish('A');
    d.undoDone(db, id, 'A');
    expect(d.getView(db, id, 'B').theirs).toBe('joined');
    finish('A'); finish('B');
    expect(code(() => d.undoDone(db, id, 'A'))).toBe('not-active');
  });
  it('refuses messages after done and in a revealing round', () => {
    finish('A');
    expect(code(() => d.addUserMessage(db, id, 'A', 'more', later(7)))).toBe('done');
    finish('B');
    expect(code(() => d.addUserMessage(db, id, 'B', 'more', later(8)))).toBe('not-active');
  });
  it('round 2 starts hidden again after a reveal', () => {
    finish('A'); const r = finish('B');
    d.saveStory(db, r.roundId, '{}', later(7));
    const next = d.openNextRound(db, id, 'B', later(8));
    expect(next.n).toBe(2);
    d.addUserMessage(db, id, 'A', 'round two A', later(9));
    expect(JSON.stringify(d.getView(db, id, 'B').rounds[1])).not.toContain('round two A');
  });
  it('cannot open a next round before the reveal', () => {
    expect(code(() => d.openNextRound(db, id, 'A', later(2)))).toBe('no-next-round');
  });
});

describe('limits and states', () => {
  beforeEach(() => { join(); });
  it('rejects empty and over-long messages', () => {
    expect(code(() => d.addUserMessage(db, id, 'A', '   ', later(2)))).toBe('invalid');
    expect(code(() => d.addUserMessage(db, id, 'A', 'x'.repeat(4001), later(2)))).toBe('invalid');
  });
  it('stops at the AI turn cap', () => {
    const { roundId } = d.addUserMessage(db, id, 'A', 'start', later(2));
    for (let i = 0; i < 40; i++) d.addAssistantMessage(db, roundId, 'a', `q${i}`, later(3));
    expect(code(() => d.addUserMessage(db, id, 'A', 'again', later(4)))).toBe('turn-cap');
  });
  it('a closed discussion takes no messages and keeps nothing revealed', () => {
    d.addUserMessage(db, id, 'A', 'A words', later(2));
    d.closeDiscussion(db, id, 'B', later(3));
    expect(code(() => d.addUserMessage(db, id, 'A', 'more', later(4)))).toBe('closed');
    expect(JSON.stringify(d.getView(db, id, 'B'))).not.toContain('A words');
  });
});

describe('safety', () => {
  beforeEach(() => { join(); });
  it('blocks this and every later round, and only the discloser knows why', () => {
    const { roundId } = d.addUserMessage(db, id, 'B', 'I am afraid of him', later(2));
    d.flagSafety(db, roundId, 'b', 'fear', later(3));
    expect(d.currentRound(db, id).state).toBe('blocked');
    expect(d.getView(db, id, 'B').disclosedBySelf).toBe(true);
    const a = d.getView(db, id, 'A');
    expect(a.blocked).toBe(true);
    expect(a.disclosedBySelf).toBe(false);
    expect(JSON.stringify(a)).not.toMatch(/fear|afraid/);
    expect(code(() => d.addUserMessage(db, id, 'A', 'hello', later(4)))).toBe('blocked');
    expect(code(() => finish('A'))).toBe('blocked');
  });
});

describe('deleteUserData', () => {
  it('removes the deleted side, closes the discussion and keeps the other side\'s words', () => {
    join();
    d.addUserMessage(db, id, 'A', 'A words', later(2));
    const { roundId } = d.addUserMessage(db, id, 'B', 'B words', later(3));
    d.writeCaseFile(db, roundId, { version: 1, events: [], interpretations: [], feelings: [], openAreas: [], safetySignals: [] }, later(4));
    d.deleteUserData(db, 'B', later(5));
    const v = d.getView(db, id, 'A');
    expect(v.state).toBe('closed');
    expect(JSON.stringify(v)).toContain('A words');
    expect(db.prepare("SELECT count(*) FROM message WHERE text = 'B words'").pluck().get()).toBe(0);
    expect(db.prepare('SELECT count(*) FROM case_file').pluck().get()).toBe(0);
  });
  it('deletes the deleted side\'s safety flags but keeps the discussion blocked and closed', () => {
    join();
    const { roundId } = d.addUserMessage(db, id, 'B', 'I am afraid', later(2));
    d.flagSafety(db, roundId, 'b', 'fear', later(3));
    d.deleteUserData(db, 'B', later(5));
    expect(db.prepare("SELECT count(*) FROM safety_flag WHERE side = 'b'").pluck().get()).toBe(0);
    const v = d.getView(db, id, 'A');
    expect(v.blocked).toBe(true);
    expect(v.state).toBe('closed');
  });
  it('is idempotent', () => {
    join();
    d.deleteUserData(db, 'B', later(5));
    expect(() => d.deleteUserData(db, 'B', later(6))).not.toThrow();
  });
});

describe('case file storage', () => {
  it('only accepts a newer version', () => {
    const { roundId } = (join(), d.addUserMessage(db, id, 'A', 'x', later(2)));
    const cf = { version: 2, events: [], interpretations: [], feelings: [], openAreas: [], safetySignals: [] };
    expect(d.writeCaseFile(db, roundId, cf, later(3))).toBe(true);
    expect(d.writeCaseFile(db, roundId, { ...cf, version: 2 }, later(4))).toBe(false);
    expect(d.readCaseFile(db, roundId).version).toBe(2);
  });
});

describe('writes after a discussion closes', () => {
  beforeEach(() => { join(); });
  it('refuses a story after the other side deleted their data', () => {
    finish('A'); const r = finish('B');
    d.deleteUserData(db, 'B', later(7));
    expect(code(() => d.saveStory(db, r.roundId, '{"x":1}', later(8)))).toBe('closed');
    const round = d.getView(db, id, 'A').rounds[0];
    expect(round?.story).toBeNull();
    expect(round?.state).not.toBe('revealed');
  });
  it('refuses a story after the discussion is closed', () => {
    finish('A'); const r = finish('B');
    d.closeDiscussion(db, id, 'A', later(7));
    expect(code(() => d.saveStory(db, r.roundId, '{}', later(8)))).toBe('closed');
  });
  it('refuses a case file after deleteUserData', () => {
    const { roundId } = d.addUserMessage(db, id, 'A', 'x', later(2));
    d.deleteUserData(db, 'B', later(3));
    const cf = { version: 1, events: [], interpretations: [], feelings: [], openAreas: [], safetySignals: [] };
    expect(d.writeCaseFile(db, roundId, cf, later(4))).toBe(false);
    expect(db.prepare('SELECT count(*) FROM case_file').pluck().get()).toBe(0);
  });
});

describe('closeness in the view', () => {
  it('is neutral outside an active round and never reads the case file there', () => {
    join();
    const roundId = d.currentRound(db, id).id;
    db.prepare("INSERT INTO case_file (round_id, json, version, updated_at) VALUES (?, 'not json', 1, 'x')").run(roundId);
    expect(() => d.getView(db, id, 'A')).toThrow(/not valid JSON/);
    d.flagSafety(db, roundId, 'a', 'fear', later(2));
    expect(d.getView(db, id, 'A').closeness).toEqual({ percent: null, canBringCloser: false });
  });
});
