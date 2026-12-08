import { randomUUID } from 'node:crypto';
import type { Locale } from '@cortex/platform-core';
import type { Db } from '@cortex/platform-db';
import { CaseFileSchema, emptyCaseFile, type CaseFile } from './casefile';
import { pickCloserEvent, sameEventsPercent } from './closeness';
import {
  AI_TURN_CAP, DiscussionError, MESSAGE_MAX, STORY_MAX_ATTEMPTS, TOPIC_MAX, other,
  type DiscussionState, type Participant, type RoundState, type SafetyKind, type Side, type SideStatus,
} from './types';

export interface DiscussionSummary {
  id: string; topic: string; side: Side; state: DiscussionState; blocked: boolean; roundN: number; roundState: RoundState;
  mine: SideStatus; theirs: SideStatus; updatedAt: string;
}
export interface TranscriptMessage { id: number; side: Side; role: 'user' | 'assistant'; text: string; createdAt: string; closer: boolean }
export interface RoundView { id: string; n: number; state: RoundState; story: unknown | null; storyFailed: boolean; messages: TranscriptMessage[] }
export interface DiscussionView {
  id: string; topic: string; side: Side; state: DiscussionState; blocked: boolean; disclosedBySelf: boolean;
  mine: SideStatus; theirs: SideStatus; closingAsked: boolean; rounds: RoundView[]; isCreator: boolean;
  closeness: { percent: number | null; canBringCloser: boolean };
}

interface DiscussionRow { id: string; topic: string; created_by: string; state: DiscussionState; blocked_at: string | null }
interface RoundRow { id: string; n: number; state: RoundState; story_json: string | null; story_attempts: number }
interface InviteRow { id: string; discussion_id: string; expires_at: string; used_at: string | null; used_by: string | null; revoked_at: string | null }

const iso = (d: Date): string => d.toISOString();

function fail(code: ConstructorParameters<typeof DiscussionError>[0], message: string): never {
  throw new DiscussionError(code, message);
}

const notFound = (): never => fail('not-found', 'This discussion does not exist or you are not part of it. Open it from your list of discussions.');

export function participantOf(db: Db, discussionId: string, userId: string): Participant {
  const row = db.prepare('SELECT user_id AS userId, side, locale FROM participant WHERE discussion_id = ? AND user_id = ?')
    .get(discussionId, userId) as Participant | undefined;
  return row ?? notFound();
}

function discussionRow(db: Db, discussionId: string): DiscussionRow {
  const row = db.prepare('SELECT id, topic, created_by, state, blocked_at FROM discussion WHERE id = ?')
    .get(discussionId) as DiscussionRow | undefined;
  return row ?? notFound();
}

function currentRoundRow(db: Db, discussionId: string): RoundRow {
  const row = db.prepare('SELECT id, n, state, story_json, story_attempts FROM round WHERE discussion_id = ? ORDER BY n DESC LIMIT 1')
    .get(discussionId) as RoundRow | undefined;
  return row ?? notFound();
}

export function currentRound(db: Db, discussionId: string): { id: string; n: number; state: RoundState } {
  const { id, n, state } = currentRoundRow(db, discussionId);
  return { id, n, state };
}

export interface RoundContext { discussionId: string; topic: string; n: number; state: RoundState; storyAttempts: number; closed: boolean }

/** Server-side facts for AI jobs. Contains the topic, so never log it or return it to a client other than a participant. */
export function roundContext(db: Db, roundId: string): RoundContext {
  const row = db.prepare(
    `SELECT r.discussion_id AS discussionId, d.topic, r.n, r.state, r.story_attempts AS storyAttempts, d.state = 'closed' AS closed
     FROM round r JOIN discussion d ON d.id = r.discussion_id WHERE r.id = ?`,
  ).get(roundId) as (Omit<RoundContext, 'closed'> & { closed: number }) | undefined;
  if (!row) return notFound();
  return { ...row, closed: row.closed === 1 };
}

export function storyAudience(db: Db, discussionId: string): { userId: string; locales: Locale[] } {
  const userId = db.prepare("SELECT user_id FROM participant WHERE discussion_id = ? AND side = 'a'").pluck().get(discussionId) as string | undefined;
  if (!userId) return notFound();
  const locales = db.prepare('SELECT DISTINCT locale FROM participant WHERE discussion_id = ? ORDER BY locale').pluck().all(discussionId) as Locale[];
  return { userId, locales };
}

export function createDiscussion(
  db: Db,
  input: { userId: string; topic: string; locale: Locale; inviteId: string; inviteExpiresAt: Date },
  now: Date,
): { id: string; roundId: string } {
  const topic = input.topic.trim();
  if (topic.length < 3 || topic.length > TOPIC_MAX) {
    fail('invalid', `The topic must be 3 to ${TOPIC_MAX} characters. Shorten or expand it and try again.`);
  }
  const id = randomUUID();
  const roundId = randomUUID();
  const at = iso(now);
  db.transaction(() => {
    db.prepare("INSERT INTO discussion (id, topic, created_by, state, created_at) VALUES (?, ?, ?, 'waiting', ?)").run(id, topic, input.userId, at);
    db.prepare("INSERT INTO participant (discussion_id, user_id, side, locale, joined_at) VALUES (?, ?, 'a', ?, ?)").run(id, input.userId, input.locale, at);
    db.prepare("INSERT INTO round (id, discussion_id, n, state, created_at) VALUES (?, ?, 1, 'active', ?)").run(roundId, id, at);
    db.prepare('INSERT INTO invite (id, discussion_id, expires_at, created_at) VALUES (?, ?, ?, ?)').run(input.inviteId, id, iso(input.inviteExpiresAt), at);
    insertSideStates(db, roundId);
  })();
  return { id, roundId };
}

function insertSideStates(db: Db, roundId: string): void {
  const stmt = db.prepare('INSERT INTO side_state (round_id, side) VALUES (?, ?)');
  stmt.run(roundId, 'a');
  stmt.run(roundId, 'b');
}

/** Invites belong to side a; anyone else gets the same answer as a stranger. */
export function assertSideA(db: Db, discussionId: string, userId: string): void {
  if (participantOf(db, discussionId, userId).side !== 'a') notFound();
}

export function replaceInvite(
  db: Db, discussionId: string, userId: string, invite: { id: string; expiresAt: Date }, now: Date,
): { revokedId: string | null } {
  assertSideA(db, discussionId, userId);
  return db.transaction(() => {
    if (discussionRow(db, discussionId).state === 'closed') fail('closed', 'This discussion is closed, so it cannot take new invitations.');
    const joined = db.prepare("SELECT 1 FROM participant WHERE discussion_id = ? AND side = 'b'").get(discussionId);
    if (joined) fail('already-in', 'The other person has already joined, so there is nothing left to invite.');
    const at = iso(now);
    const old = db.prepare(
      'SELECT id FROM invite WHERE discussion_id = ? AND used_at IS NULL AND revoked_at IS NULL ORDER BY created_at DESC, rowid DESC LIMIT 1',
    ).pluck().get(discussionId) as string | undefined;
    db.prepare('UPDATE invite SET revoked_at = ? WHERE discussion_id = ? AND used_at IS NULL AND revoked_at IS NULL').run(at, discussionId);
    db.prepare('INSERT INTO invite (id, discussion_id, expires_at, created_at) VALUES (?, ?, ?, ?)').run(invite.id, discussionId, iso(invite.expiresAt), at);
    return { revokedId: old ?? null };
  })();
}

export function currentInviteId(db: Db, discussionId: string, userId: string, now: Date = new Date()): string | null {
  assertSideA(db, discussionId, userId);
  const row = db.prepare(
    `SELECT id FROM invite WHERE discussion_id = ? AND used_at IS NULL AND revoked_at IS NULL AND expires_at > ?
     ORDER BY created_at DESC, rowid DESC LIMIT 1`,
  ).pluck().get(discussionId, iso(now)) as string | undefined;
  return row ?? null;
}

const isSideB = (db: Db, discussionId: string, userId: string): boolean =>
  db.prepare("SELECT 1 FROM participant WHERE discussion_id = ? AND user_id = ? AND side = 'b'").get(discussionId, userId) !== undefined;

export function claimInvite(db: Db, input: { inviteId: string | null; userId: string; locale: Locale }, now: Date): { discussionId: string } {
  return db.transaction(() => {
    const row = input.inviteId === null ? undefined : db.prepare(
      'SELECT id, discussion_id, expires_at, used_at, used_by, revoked_at FROM invite WHERE id = ?',
    ).get(input.inviteId) as InviteRow | undefined;
    // Opening the link again (a bookmark, a second device) is a visit, not a second join.
    if (row && (row.used_by === input.userId || isSideB(db, row.discussion_id, input.userId))) return { discussionId: row.discussion_id };
    if (!row || row.revoked_at) fail('invite-invalid', 'This invitation link is not valid. Ask the other person to send you a fresh link.');
    if (row.used_at) fail('invite-used', 'This invitation has already been used. Ask the other person to create a new link.');
    if (new Date(row.expires_at) <= now) fail('invite-expired', 'This invitation has expired. Ask the other person to create a new link.');
    const disc = discussionRow(db, row.discussion_id);
    if (disc.created_by === input.userId) {
      fail('invite-own', 'This is your own invitation. Send the link to the other person; you are already side A.');
    }
    const existing = db.prepare('SELECT 1 FROM participant WHERE discussion_id = ? AND user_id = ?').get(disc.id, input.userId);
    if (existing) fail('already-in', 'You are already part of this discussion. Open it from your list of discussions.');
    if (disc.state === 'closed') fail('closed', 'This discussion has been closed. Ask the other person to start a new one.');
    const sideB = db.prepare("SELECT 1 FROM participant WHERE discussion_id = ? AND side = 'b'").get(disc.id);
    if (sideB) fail('invite-used', 'This discussion already has two people. Ask the other person to create a new link.');
    const at = iso(now);
    db.prepare("INSERT INTO participant (discussion_id, user_id, side, locale, joined_at) VALUES (?, ?, 'b', ?, ?)").run(disc.id, input.userId, input.locale, at);
    db.prepare('UPDATE invite SET used_at = ?, used_by = ? WHERE id = ?').run(at, input.userId, row.id);
    db.prepare("UPDATE discussion SET state = 'active' WHERE id = ? AND state = 'waiting'").run(disc.id);
    return { discussionId: disc.id };
  }).immediate();
}

interface MessageRow { id: number; side: Side; role: 'user' | 'assistant'; text: string; createdAt: string; closer: number }
/** Only whether a question was a bring-closer one leaves the server, never the case-file event id. */
const MESSAGE_COLUMNS = 'm.id, m.side, m.role, m.text, m.created_at AS createdAt, m.closer_event IS NOT NULL AS closer';
const asMessage = (r: MessageRow): TranscriptMessage => ({ ...r, closer: r.closer === 1 });

/** The read rule: a viewer reads their own messages always, and the other side's only once the round is revealed. */
export function readableMessages(db: Db, roundId: string, viewer: Side): TranscriptMessage[] {
  return (db.prepare(`SELECT ${MESSAGE_COLUMNS} FROM message m JOIN round r ON r.id = m.round_id
    WHERE m.round_id = ? AND (m.side = ? OR r.state = 'revealed') ORDER BY m.id`).all(roundId, viewer) as MessageRow[]).map(asMessage);
}

export function ownTranscript(db: Db, roundId: string, side: Side): TranscriptMessage[] {
  return (db.prepare(`SELECT ${MESSAGE_COLUMNS} FROM message m
    WHERE m.round_id = ? AND m.side = ? ORDER BY m.id`).all(roundId, side) as MessageRow[]).map(asMessage);
}

/** Texts of the side opposite to `side`, across all rounds. For the leak guard only; never return these to a client. */
export function otherSideUserTexts(db: Db, discussionId: string, side: Side): string[] {
  return db.prepare(`SELECT m.text FROM message m JOIN round r ON r.id = m.round_id
    WHERE r.discussion_id = ? AND m.side = ? AND m.role = 'user' ORDER BY m.id`).pluck().all(discussionId, other(side)) as string[];
}

function sideStatus(db: Db, discussionId: string, round: RoundRow, side: Side): SideStatus {
  const present = db.prepare('SELECT 1 FROM participant WHERE discussion_id = ? AND side = ?').get(discussionId, side);
  if (!present) return 'invited';
  const done = db.prepare('SELECT done_at FROM side_state WHERE round_id = ? AND side = ?').pluck().get(round.id, side) as string | null | undefined;
  if (done) return 'done';
  const talked = db.prepare("SELECT 1 FROM message WHERE round_id = ? AND side = ? AND role = 'user' LIMIT 1").get(round.id, side);
  return talked ? 'talking' : 'joined';
}

export function listForUser(db: Db, userId: string): DiscussionSummary[] {
  const rows = db.prepare(
    `SELECT d.id, d.topic, d.state, d.blocked_at AS blockedAt, p.side,
       MAX(d.created_at, COALESCE(d.closed_at, ''), COALESCE(d.blocked_at, ''), COALESCE(r.revealed_at, ''), r.created_at,
         COALESCE((SELECT MAX(created_at) FROM message WHERE round_id = r.id AND side = p.side), '')) AS updatedAt
     FROM participant p JOIN discussion d ON d.id = p.discussion_id
     JOIN round r ON r.discussion_id = d.id AND r.n = (SELECT MAX(n) FROM round WHERE discussion_id = d.id)
     WHERE p.user_id = ? ORDER BY updatedAt DESC, d.id`,
  ).all(userId) as { id: string; topic: string; state: DiscussionState; blockedAt: string | null; side: Side; updatedAt: string }[];
  return rows.map((row) => {
    const round = currentRoundRow(db, row.id);
    return {
      id: row.id, topic: row.topic, side: row.side, state: row.state, blocked: row.blockedAt !== null,
      roundN: round.n, roundState: round.state,
      mine: sideStatus(db, row.id, round, row.side), theirs: sideStatus(db, row.id, round, other(row.side)),
      updatedAt: row.updatedAt,
    };
  });
}

export function getView(db: Db, discussionId: string, userId: string): DiscussionView {
  const me = participantOf(db, discussionId, userId);
  const disc = discussionRow(db, discussionId);
  const roundRows = db.prepare('SELECT id, n, state, story_json, story_attempts FROM round WHERE discussion_id = ? ORDER BY n')
    .all(discussionId) as RoundRow[];
  const current = roundRows[roundRows.length - 1];
  if (!current) return notFound();
  const rounds: RoundView[] = roundRows.map((r) => ({
    id: r.id, n: r.n, state: r.state,
    story: r.state === 'revealed' && r.story_json !== null ? (JSON.parse(r.story_json) as unknown) : null,
    storyFailed: r.state === 'revealing' && r.story_attempts >= STORY_MAX_ATTEMPTS,
    messages: readableMessages(db, r.id, me.side),
  }));
  const disclosed = db.prepare(
    'SELECT 1 FROM safety_flag f JOIN round r ON r.id = f.round_id WHERE r.discussion_id = ? AND f.side = ? LIMIT 1',
  ).get(discussionId, me.side);
  const asked = db.prepare('SELECT closing_asked_at FROM side_state WHERE round_id = ? AND side = ?')
    .pluck().get(current.id, me.side) as string | null | undefined;
  return {
    id: disc.id, topic: disc.topic, side: me.side, state: disc.state, blocked: disc.blocked_at !== null,
    disclosedBySelf: disclosed !== undefined,
    mine: sideStatus(db, discussionId, current, me.side), theirs: sideStatus(db, discussionId, current, other(me.side)),
    closingAsked: Boolean(asked), rounds, isCreator: disc.created_by === userId,
    closeness: current.state === 'active' && disc.state !== 'closed' && disc.blocked_at === null
      ? closenessFor(db, discussionId, current.id, me.side) : { percent: null, canBringCloser: false },
  };
}

function closenessFor(db: Db, discussionId: string, roundId: string, side: Side): DiscussionView['closeness'] {
  const cf = readCaseFile(db, roundId);
  const pick = pickCloserEvent(cf, side, closerAsked(db, roundId, side), otherSideUserTexts(db, discussionId, side));
  return { percent: sameEventsPercent(cf), canBringCloser: pick !== null };
}

interface WriteContext { side: Side; round: RoundRow }

function writeContext(db: Db, discussionId: string, userId: string): WriteContext {
  const me = participantOf(db, discussionId, userId);
  const disc = discussionRow(db, discussionId);
  if (disc.state === 'closed') fail('closed', 'This discussion is closed. Start a new discussion if you want to keep talking.');
  const round = currentRoundRow(db, discussionId);
  if (disc.blocked_at !== null || round.state === 'blocked') {
    fail('blocked', 'This discussion is paused. Open it to see the support information and next steps.');
  }
  if (round.state !== 'active') fail('not-active', 'This round is no longer taking messages. Wait for the story, or open the next round once it is shown.');
  const done = db.prepare('SELECT done_at FROM side_state WHERE round_id = ? AND side = ?').pluck().get(round.id, me.side) as string | null | undefined;
  if (done) fail('done', 'You have already said it for this round. Press "Undo" if you want to add more.');
  return { side: me.side, round };
}

export function aiTurns(db: Db, roundId: string, side: Side): number {
  return db.prepare("SELECT count(*) FROM message WHERE round_id = ? AND side = ? AND role = 'assistant'").pluck().get(roundId, side) as number;
}

function insertMessage(
  db: Db, roundId: string, side: Side, role: 'user' | 'assistant', text: string, now: Date, closerEvent: string | null = null,
): TranscriptMessage {
  return asMessage(db.prepare(
    `INSERT INTO message (round_id, side, role, text, created_at, closer_event) VALUES (?, ?, ?, ?, ?, ?)
     RETURNING id, side, role, text, created_at AS createdAt, closer_event IS NOT NULL AS closer`,
  ).get(roundId, side, role, text, iso(now), closerEvent) as MessageRow);
}

/** Case-file events this side was already asked about in the round, so none is asked twice. */
export function closerAsked(db: Db, roundId: string, side: Side): string[] {
  return db.prepare("SELECT closer_event FROM message WHERE round_id = ? AND side = ? AND closer_event IS NOT NULL ORDER BY id")
    .pluck().all(roundId, side) as string[];
}

export function questionsSinceCloser(db: Db, roundId: string, side: Side): number {
  return db.prepare(
    `SELECT count(*) FROM message WHERE round_id = ? AND side = ? AND role = 'assistant'
     AND id > COALESCE((SELECT MAX(id) FROM message WHERE round_id = ? AND side = ? AND closer_event IS NOT NULL), 0)`,
  ).pluck().get(roundId, side, roundId, side) as number;
}

export function addUserMessage(
  db: Db, discussionId: string, userId: string, text: string, now: Date,
): { roundId: string; side: Side; messageId: number } {
  const body = text.trim();
  if (body.length < 1 || body.length > MESSAGE_MAX) {
    fail('invalid', `A message must be 1 to ${MESSAGE_MAX} characters. Shorten it or split it into two messages.`);
  }
  return db.transaction(() => {
    const { side, round } = writeContext(db, discussionId, userId);
    if (aiTurns(db, round.id, side) >= AI_TURN_CAP) {
      fail('turn-cap', `This round has reached ${AI_TURN_CAP} questions. Press "I have said it" to finish your side.`);
    }
    const msg = insertMessage(db, round.id, side, 'user', body, now);
    return { roundId: round.id, side, messageId: msg.id };
  })();
}

export function addAssistantMessage(db: Db, roundId: string, side: Side, text: string, now: Date): TranscriptMessage {
  return insertMessage(db, roundId, side, 'assistant', text, now);
}

function assertRoundWritable(db: Db, roundId: string): void {
  const ctx = roundContext(db, roundId);
  if (ctx.closed) fail('closed', 'This discussion was closed while the question was being written, so nothing was saved. Start a new discussion if you want to continue.');
  if (ctx.state !== 'active') fail('not-active', 'This round stopped taking answers while the question was being written. Reload the discussion.');
}

/** For AI replies that arrive after an await: re-checks closed and round state in the same transaction as the insert. */
export function addAssistantMessageGuarded(
  db: Db, roundId: string, side: Side, text: string, now: Date, closerEvent: string | null = null,
): TranscriptMessage {
  return db.transaction(() => {
    assertRoundWritable(db, roundId);
    return insertMessage(db, roundId, side, 'assistant', text, now, closerEvent);
  }).immediate();
}

export function flagCrisisGuarded(db: Db, roundId: string, side: Side, now: Date): void {
  db.transaction(() => {
    if (roundContext(db, roundId).closed) fail('closed', 'This discussion was closed before the safety check finished, so nothing was saved.');
    flagSafety(db, roundId, side, 'crisis', now);
  }).immediate();
}

export function askClosing(db: Db, discussionId: string, userId: string, question: string, now: Date): TranscriptMessage {
  return db.transaction(() => {
    const { side, round } = writeContext(db, discussionId, userId);
    const asked = db.prepare('SELECT closing_asked_at FROM side_state WHERE round_id = ? AND side = ?')
      .pluck().get(round.id, side) as string | null | undefined;
    if (asked) {
      const last = db.prepare(
        `SELECT ${MESSAGE_COLUMNS} FROM message m WHERE m.round_id = ? AND m.side = ? AND m.role = 'assistant' ORDER BY m.id DESC LIMIT 1`,
      ).get(round.id, side) as MessageRow | undefined;
      if (last) return asMessage(last);
    }
    const msg = insertMessage(db, round.id, side, 'assistant', question, now);
    db.prepare('UPDATE side_state SET closing_asked_at = ? WHERE round_id = ? AND side = ?').run(iso(now), round.id, side);
    return msg;
  })();
}

function assertOpenAndUnblocked(db: Db, discussionId: string): RoundRow {
  const disc = discussionRow(db, discussionId);
  if (disc.state === 'closed') fail('closed', 'This discussion is closed. Start a new discussion if you want to keep talking.');
  const round = currentRoundRow(db, discussionId);
  if (disc.blocked_at !== null || round.state === 'blocked') {
    fail('blocked', 'This discussion is paused. Open it to see the support information and next steps.');
  }
  return round;
}

export function markDone(db: Db, discussionId: string, userId: string, now: Date): { bothDone: boolean; roundId: string } {
  return db.transaction(() => {
    const me = participantOf(db, discussionId, userId);
    const round = assertOpenAndUnblocked(db, discussionId);
    if (round.state !== 'active') fail('not-active', 'This round is already finished for both of you. Wait for the story to be shown.');
    const asked = db.prepare('SELECT closing_asked_at FROM side_state WHERE round_id = ? AND side = ?')
      .pluck().get(round.id, me.side) as string | null | undefined;
    if (!asked) fail('closing-first', 'Answer the closing question first, then press the button again.');
    db.prepare('UPDATE side_state SET done_at = COALESCE(done_at, ?) WHERE round_id = ? AND side = ?').run(iso(now), round.id, me.side);
    const doneCount = db.prepare('SELECT count(*) FROM side_state WHERE round_id = ? AND done_at IS NOT NULL').pluck().get(round.id) as number;
    const sideB = db.prepare("SELECT 1 FROM participant WHERE discussion_id = ? AND side = 'b'").get(discussionId);
    if (doneCount < 2 || !sideB) return { bothDone: false, roundId: round.id };
    const changed = db.prepare("UPDATE round SET state = 'revealing' WHERE id = ? AND state = 'active'").run(round.id).changes;
    return { bothDone: changed === 1, roundId: round.id };
  }).immediate();
}

export function undoDone(db: Db, discussionId: string, userId: string): void {
  db.transaction(() => {
    const me = participantOf(db, discussionId, userId);
    const round = assertOpenAndUnblocked(db, discussionId);
    if (round.state !== 'active') fail('not-active', 'The other side has also finished, so this round can no longer be reopened.');
    const changed = db.prepare('UPDATE side_state SET done_at = NULL WHERE round_id = ? AND side = ? AND done_at IS NOT NULL').run(round.id, me.side).changes;
    if (changed === 0) fail('not-done', 'You have not pressed "I have said it" in this round, so there is nothing to undo.');
  })();
}

/** Marks the discussion's unused invites revoked and returns their ids, so the caller revokes the platform links too. */
function revokeOpenInvites(db: Db, discussionId: string, now: Date): string[] {
  return db.prepare('UPDATE invite SET revoked_at = ? WHERE discussion_id = ? AND used_at IS NULL AND revoked_at IS NULL RETURNING id')
    .pluck().all(iso(now), discussionId) as string[];
}

export function closeDiscussion(db: Db, discussionId: string, userId: string, now: Date): { revokedInviteIds: string[] } {
  participantOf(db, discussionId, userId);
  return db.transaction(() => {
    const changed = db.prepare("UPDATE discussion SET state = 'closed', closed_by = ?, closed_at = ? WHERE id = ? AND state != 'closed'")
      .run(userId, iso(now), discussionId).changes;
    if (changed === 0) fail('closed', 'This discussion is already closed.');
    return { revokedInviteIds: revokeOpenInvites(db, discussionId, now) };
  })();
}

/** Run before deleteUserData: once the rows are gone, the waiting platform links could no longer be found. */
export function revokeOpenInvitesOf(db: Db, userId: string, now: Date): string[] {
  return db.transaction(() => {
    const ids = db.prepare('SELECT discussion_id FROM participant WHERE user_id = ?').pluck().all(userId) as string[];
    return ids.flatMap((id) => revokeOpenInvites(db, id, now));
  })();
}

export function openNextRound(db: Db, discussionId: string, userId: string, now: Date): { roundId: string; n: number } {
  participantOf(db, discussionId, userId);
  return db.transaction(() => {
    const round = assertOpenAndUnblocked(db, discussionId);
    if (round.state !== 'revealed') fail('no-next-round', 'The next round opens after the story of this round is shown to both of you.');
    const roundId = randomUUID();
    const n = round.n + 1;
    db.prepare("INSERT INTO round (id, discussion_id, n, state, created_at) VALUES (?, ?, ?, 'active', ?)").run(roundId, discussionId, n, iso(now));
    insertSideStates(db, roundId);
    return { roundId, n };
  }).immediate();
}

export function flagSafety(db: Db, roundId: string, side: Side, kind: SafetyKind, now: Date): void {
  db.transaction(() => {
    const discussionId = db.prepare('SELECT discussion_id FROM round WHERE id = ?').pluck().get(roundId) as string | undefined;
    if (!discussionId) notFound();
    const at = iso(now);
    db.prepare('INSERT INTO safety_flag (round_id, side, kind, created_at) VALUES (?, ?, ?, ?)').run(roundId, side, kind, at);
    db.prepare("UPDATE round SET state = 'blocked' WHERE id = ? AND state IN ('active', 'revealing')").run(roundId);
    db.prepare('UPDATE discussion SET blocked_at = COALESCE(blocked_at, ?) WHERE id = ?').run(at, discussionId);
  })();
}

const OPEN_DISCUSSION = "EXISTS (SELECT 1 FROM discussion d WHERE d.id = round.discussion_id AND d.state != 'closed')";

/** Refuses once the discussion is closed, so in-flight generation cannot resurrect deleted or unrevealed content. */
export function saveStory(db: Db, roundId: string, storyJson: string, now: Date): void {
  db.transaction(() => {
    const changed = db.prepare(
      `UPDATE round SET story_json = ?, state = 'revealed', revealed_at = ? WHERE id = ? AND state = 'revealing' AND ${OPEN_DISCUSSION}`,
    ).run(storyJson, iso(now), roundId).changes;
    if (changed === 1) return;
    const closed = db.prepare("SELECT 1 FROM round r JOIN discussion d ON d.id = r.discussion_id WHERE r.id = ? AND d.state = 'closed'").get(roundId);
    if (closed) fail('closed', 'This discussion was closed before the story was ready, so nothing was revealed. Start a new discussion if you want to continue.');
    fail('not-active', 'This round is not waiting for a story, so the story was not saved. Reload the discussion.');
  })();
}

export function storyFailed(db: Db, roundId: string): number {
  const attempts = db.prepare('UPDATE round SET story_attempts = story_attempts + 1 WHERE id = ? RETURNING story_attempts')
    .pluck().get(roundId) as number | undefined;
  return attempts ?? notFound();
}

export function readCaseFile(db: Db, roundId: string): CaseFile {
  const json = db.prepare('SELECT json FROM case_file WHERE round_id = ?').pluck().get(roundId) as string | undefined;
  if (json === undefined) return emptyCaseFile();
  let raw: unknown;
  try { raw = JSON.parse(json); } catch {
    throw new Error(`Stored case file for round ${roundId} is not valid JSON. The row is corrupt; delete it from case_file to restart the interview.`);
  }
  const parsed = CaseFileSchema.safeParse(raw);
  if (!parsed.success) {
    throw new Error(`Stored case file for round ${roundId} does not match the schema. The row is corrupt; delete it from case_file to restart the interview.`);
  }
  return parsed.data;
}

/** `folded` moves that side's fold point forward: every user message of the side up to that id is in this file. */
export function writeCaseFile(db: Db, roundId: string, cf: CaseFile, now: Date, folded?: { side: Side; through: number }): boolean {
  const through = (side: Side): number => (folded?.side === side ? folded.through : 0);
  const changed = db.prepare(
    `INSERT INTO case_file (round_id, json, version, folded_through_a, folded_through_b, updated_at)
     SELECT ?, ?, ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM round r JOIN discussion d ON d.id = r.discussion_id WHERE r.id = ? AND d.state != 'closed')
     ON CONFLICT(round_id) DO UPDATE SET json = excluded.json, version = excluded.version, updated_at = excluded.updated_at,
       folded_through_a = MAX(case_file.folded_through_a, excluded.folded_through_a),
       folded_through_b = MAX(case_file.folded_through_b, excluded.folded_through_b)
     WHERE excluded.version > case_file.version`,
  ).run(roundId, JSON.stringify(cf), cf.version, through('a'), through('b'), iso(now), roundId).changes;
  return changed > 0;
}

export function foldedThrough(db: Db, roundId: string, side: Side): number {
  const v = db.prepare(`SELECT ${side === 'a' ? 'folded_through_a' : 'folded_through_b'} FROM case_file WHERE round_id = ?`).pluck().get(roundId) as number | undefined;
  return v ?? 0;
}

export function participantBySide(db: Db, discussionId: string, side: Side): Participant | null {
  const row = db.prepare('SELECT user_id AS userId, side, locale FROM participant WHERE discussion_id = ? AND side = ?')
    .get(discussionId, side) as Participant | undefined;
  return row ?? null;
}

export function previousStories(db: Db, discussionId: string, beforeN: number): string[] {
  return db.prepare(
    "SELECT story_json FROM round WHERE discussion_id = ? AND n < ? AND state = 'revealed' AND story_json IS NOT NULL ORDER BY n",
  ).pluck().all(discussionId, beforeN) as string[];
}

export function deleteUserData(db: Db, userId: string, now: Date): void {
  db.transaction(() => {
    const parts = db.prepare('SELECT discussion_id, side FROM participant WHERE user_id = ?').all(userId) as { discussion_id: string; side: Side }[];
    for (const { discussion_id: id, side } of parts) {
      db.prepare('DELETE FROM message WHERE side = ? AND round_id IN (SELECT id FROM round WHERE discussion_id = ?)').run(side, id);
      db.prepare('DELETE FROM safety_flag WHERE side = ? AND round_id IN (SELECT id FROM round WHERE discussion_id = ?)').run(side, id);
      db.prepare('DELETE FROM case_file WHERE round_id IN (SELECT id FROM round WHERE discussion_id = ?)').run(id);
      db.prepare('UPDATE round SET story_json = NULL WHERE discussion_id = ?').run(id);
      db.prepare('DELETE FROM participant WHERE discussion_id = ? AND user_id = ?').run(id, userId);
      db.prepare("UPDATE discussion SET state = 'closed', closed_at = ?, closed_by = NULL WHERE id = ? AND state != 'closed'").run(iso(now), id);
      db.prepare('DELETE FROM discussion WHERE id = ? AND NOT EXISTS (SELECT 1 FROM participant WHERE discussion_id = ?)').run(id, id);
    }
  })();
}
