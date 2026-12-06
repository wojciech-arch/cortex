import { randomUUID } from 'node:crypto';
import { isLocale, type Locale } from '@cortex/platform-core';
import type { Db } from '@cortex/platform-db';
import { DeckError, drawCards, getCardView, getSpreadById, getSpreadBySlug, type CardView, type SpreadView } from './deck';
import type { DialogMessage } from './dialog';
import { getSettings } from './settings';
import { sessionContentLocale } from './translations';

export type SessionErrorCode =
  | 'not-found' | 'daily-limit' | 'situation-length' | 'closed' | 'turn-limit' | 'bad-position' | 'bad-request' | 'busy'
  | 'not-revealed' | 'invalid' | 'same-mode' | 'spread-needs-two' | 'insight-exists';
export class SessionError extends Error {
  constructor(readonly code: SessionErrorCode, message: string) {
    super(message);
    this.name = 'SessionError';
  }
}

type Status = 'open' | 'closed' | 'crisis';
interface SessionRow {
  id: string; user_id: string; locale: string; content_locale: string; situation: string; spread_id: number; status: Status;
  created_at: string; closed_at: string | null;
}
interface CardRow {
  position_idx: number; card_id: string; insight: string | null; move_accepted: number; rejected: number; revealed_at: string | null;
  checkin_due_at: string | null; checkin_note: string | null; checkin_at: string | null; atlas_insight: string | null;
}

/** `messages` and `aiTurns` are the per-card readings of sessions from before migration 0005: read-only history. */
export interface SessionCardDetail {
  positionIdx: number; card: CardView; insight: string | null; moveAccepted: boolean; rejected: boolean; revealedAt: string | null;
  checkinDueAt: string | null; checkinNote: string | null; checkinAt: string | null; atlasInsight: string | null;
  messages: { role: 'user' | 'ai'; body: string; createdAt: string }[]; aiTurns: number;
}
/** `locale` is the UI language the session started in; `contentLocale` is the language the AI replies in. */
export interface SessionDetail {
  id: string; status: Status; locale: Locale; contentLocale: Locale; situation: string; createdAt: string; closedAt: string | null;
  spread: SpreadView; cards: SessionCardDetail[];
  dialog: DialogMessage[]; dialogTurns: number; dialogTurnsUsed: number;
}

const dayStartIso = (now: Date) => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())).toISOString();
const toLocale = (v: string): Locale => (isLocale(v) ? v : 'pl');

function ownSession(db: Db, userId: string, sessionId: string): SessionRow {
  const row = db.prepare('SELECT * FROM session WHERE id = ? AND user_id = ?').get(sessionId, userId) as SessionRow | undefined;
  if (!row) throw new SessionError('not-found', 'Session not found in your journal.');
  return row;
}

export function sessionsCreatedToday(db: Db, userId: string, now: Date): number {
  return db.prepare('SELECT count(*) FROM session_start WHERE user_id = ? AND started_at >= ?').pluck().get(userId, dayStartIso(now)) as number;
}

export function createSession(db: Db, input: { userId: string; locale: Locale; situation: string; spreadSlug: string }, now: Date): { id: string } {
  const situation = input.situation.trim();
  if (situation.length < 20 || situation.length > 2000) {
    throw new SessionError('situation-length', 'Describe the situation in 20 to 2000 characters.');
  }
  const { sessionsPerDay } = getSettings(db);
  if (sessionsCreatedToday(db, input.userId, now) >= sessionsPerDay) {
    throw new SessionError('daily-limit', `You have started ${sessionsPerDay} sessions today. Come back tomorrow, or reread your journal.`);
  }
  const spread = getSpreadBySlug(db, input.spreadSlug, input.locale);
  if (!spread || spread.status !== 'published') throw new DeckError('spread-unavailable', 'This spread is not available. Pick another one.');
  const slots = spread.positions.map((p) => p.idx);
  const cards = drawCards(db, slots.length, input.locale);
  const contentLocale = sessionContentLocale(db, input.locale, spread.id, cards);
  const id = randomUUID();
  db.transaction(() => {
    db.prepare(`INSERT INTO session (id, user_id, locale, content_locale, situation, spread_id, status, created_at) VALUES (?, ?, ?, ?, ?, ?, 'open', ?)`)
      .run(id, input.userId, input.locale, contentLocale, situation, spread.id, now.toISOString());
    db.prepare('INSERT INTO session_start (user_id, started_at) VALUES (?, ?)').run(input.userId, now.toISOString());
    const ins = db.prepare('INSERT INTO session_card (session_id, position_idx, card_id) VALUES (?, ?, ?)');
    cards.forEach((cardId, i) => ins.run(id, slots[i], cardId));
  })();
  return { id };
}

/** `textIn: 'content'` renders the cards and the spread in the session's content language, as the AI reads them. */
export function getSessionDetail(db: Db, userId: string, sessionId: string, textIn: 'ui' | 'content' = 'ui'): SessionDetail {
  const s = ownSession(db, userId, sessionId);
  const locale = toLocale(s.locale);
  const contentLocale = toLocale(s.content_locale);
  const textLocale = textIn === 'content' ? contentLocale : locale;
  const rows = db.prepare('SELECT * FROM session_card WHERE session_id = ? ORDER BY position_idx').all(s.id) as CardRow[];
  const spread = getSpreadById(db, s.spread_id, textLocale, rows.map((r) => r.position_idx));
  if (!spread) throw new Error(`Spread ${s.spread_id} missing for session ${s.id}; the spread row was deleted.`);
  const msgs = db.prepare('SELECT position_idx, role, body, created_at FROM message WHERE session_id = ? ORDER BY id').all(s.id) as { position_idx: number; role: 'user' | 'ai'; body: string; created_at: string }[];
  const dialog = db.prepare('SELECT mode, role, body, created_at AS createdAt FROM dialog_message WHERE session_id = ? ORDER BY id').all(s.id) as DialogMessage[];
  return {
    id: s.id, status: s.status, locale, contentLocale, situation: s.situation, createdAt: s.created_at, closedAt: s.closed_at, spread,
    dialog, dialogTurns: getSettings(db).dialogTurns, dialogTurnsUsed: dialog.filter((m) => m.role === 'ai').length,
    cards: rows.map((r) => {
      const card = getCardView(db, r.card_id, textLocale);
      if (!card) throw new Error(`Card ${r.card_id} has no text; it was deleted from the deck.`);
      const messages = msgs.filter((m) => m.position_idx === r.position_idx).map((m) => ({ role: m.role, body: m.body, createdAt: m.created_at }));
      return {
        positionIdx: r.position_idx, card, insight: r.insight, moveAccepted: r.move_accepted === 1,
        rejected: r.rejected === 1, revealedAt: r.revealed_at,
        checkinDueAt: r.checkin_due_at, checkinNote: r.checkin_note, checkinAt: r.checkin_at, atlasInsight: r.atlas_insight,
        messages, aiTurns: messages.filter((m) => m.role === 'ai').length,
      };
    }),
  };
}

export function assertOpenPosition(db: Db, userId: string, sessionId: string, positionIdx: number): { locale: Locale } {
  const s = ownSession(db, userId, sessionId);
  if (s.status !== 'open') throw new SessionError('closed', 'This session is closed. Start a new one from the home screen.');
  const exists = db.prepare('SELECT 1 FROM session_card WHERE session_id = ? AND position_idx = ?').pluck().get(sessionId, positionIdx);
  if (!exists) throw new SessionError('bad-position', `This session has no card at position ${positionIdx + 1}.`);
  return { locale: toLocale(s.locale) };
}

/** Idempotent: the first reveal time is kept. */
export function revealCard(db: Db, userId: string, sessionId: string, positionIdx: number, now: Date): void {
  assertOpenPosition(db, userId, sessionId, positionIdx);
  db.prepare('UPDATE session_card SET revealed_at = COALESCE(revealed_at, ?) WHERE session_id = ? AND position_idx = ?').run(now.toISOString(), sessionId, positionIdx);
}

export interface CardPatch { insight?: string | null; moveAccepted?: boolean; rejected?: boolean }

export function updateCard(db: Db, userId: string, sessionId: string, positionIdx: number, patch: CardPatch, now: Date): void {
  const { locale } = assertOpenPosition(db, userId, sessionId, positionIdx);
  const card = db.prepare('SELECT card_id, revealed_at FROM session_card WHERE session_id = ? AND position_idx = ?').get(sessionId, positionIdx) as { card_id: string; revealed_at: string | null };
  if (card.revealed_at === null) throw new SessionError('not-revealed', 'Odkryj kartę, zanim ją opiszesz.');
  if (patch.moveAccepted === true && !getCardView(db, card.card_id, locale)?.move) throw new SessionError('invalid', 'This card has no move to accept.');
  if (patch.insight !== undefined) {
    const insight = patch.insight?.trim() || null;
    if (insight && insight.length > 300) throw new SessionError('bad-request', 'Keep the insight under 300 characters.');
    db.prepare('UPDATE session_card SET insight = ? WHERE session_id = ? AND position_idx = ?').run(insight, sessionId, positionIdx);
  }
  if (patch.rejected !== undefined) {
    db.prepare('UPDATE session_card SET rejected = ? WHERE session_id = ? AND position_idx = ?').run(patch.rejected ? 1 : 0, sessionId, positionIdx);
  }
  if (patch.moveAccepted !== undefined) {
    const accepted = patch.moveAccepted;
    const days = getSettings(db).checkinDays;
    db.transaction(() => {
      const was = db.prepare('SELECT move_accepted FROM session_card WHERE session_id = ? AND position_idx = ?').pluck().get(sessionId, positionIdx) as number;
      if (accepted && was === 0) {
        const due = new Date(now.getTime() + days * 86_400_000).toISOString();
        db.prepare('UPDATE session_card SET move_accepted = 1, checkin_due_at = ?, checkin_note = NULL, checkin_at = NULL WHERE session_id = ? AND position_idx = ?')
          .run(due, sessionId, positionIdx);
      } else if (!accepted) {
        db.prepare('UPDATE session_card SET move_accepted = 0, checkin_due_at = NULL, checkin_note = NULL, checkin_at = NULL WHERE session_id = ? AND position_idx = ?')
          .run(sessionId, positionIdx);
      }
    })();
  }
}

export function closeSession(db: Db, userId: string, sessionId: string, now: Date, status: 'closed' | 'crisis' = 'closed'): void {
  ownSession(db, userId, sessionId);
  const guard = status === 'crisis' ? `status != 'crisis'` : `status = 'open'`;
  db.prepare(`UPDATE session SET status = ?, closed_at = COALESCE(closed_at, ?) WHERE id = ? AND ${guard}`).run(status, now.toISOString(), sessionId);
}

export function closeStaleSessions(db: Db, userId: string, now: Date): number {
  const cutoff = new Date(now.getTime() - 24 * 3600_000).toISOString();
  return db.prepare(`UPDATE session SET status = 'closed', closed_at = ? WHERE user_id = ? AND status = 'open' AND created_at <= ?`)
    .run(now.toISOString(), userId, cutoff).changes;
}

export interface JournalItem {
  id: string; createdAt: string; status: Status; situationExcerpt: string; spreadName: string;
  cards: { name: string; insight: string | null }[];
}

export function listJournal(db: Db, userId: string, locale: Locale): JournalItem[] {
  const sessions = db.prepare('SELECT * FROM session WHERE user_id = ? ORDER BY created_at DESC').all(userId) as SessionRow[];
  return sessions.map((s) => {
    const cards = db.prepare('SELECT card_id, insight FROM session_card WHERE session_id = ? ORDER BY position_idx').all(s.id) as { card_id: string; insight: string | null }[];
    return {
      id: s.id, createdAt: s.created_at, status: s.status,
      situationExcerpt: s.situation.length > 140 ? `${s.situation.slice(0, 140)}…` : s.situation,
      spreadName: getSpreadById(db, s.spread_id, locale)?.name ?? '',
      cards: cards.map((c) => ({ name: getCardView(db, c.card_id, locale)?.name ?? c.card_id, insight: c.insight })),
    };
  });
}

export interface DueCheckin { sessionId: string; positionIdx: number; cardName: string; move: string; dueAt: string }

export function dueCheckins(db: Db, userId: string, now: Date, locale: Locale): DueCheckin[] {
  const rows = db.prepare(`SELECT sc.session_id, sc.position_idx, sc.card_id, sc.checkin_due_at FROM session_card sc
    JOIN session s ON s.id = sc.session_id
    WHERE s.user_id = ? AND sc.move_accepted = 1 AND sc.checkin_at IS NULL AND sc.checkin_due_at <= ?
    ORDER BY sc.checkin_due_at`).all(userId, now.toISOString()) as { session_id: string; position_idx: number; card_id: string; checkin_due_at: string }[];
  return rows.map((r) => {
    const card = getCardView(db, r.card_id, locale);
    return { sessionId: r.session_id, positionIdx: r.position_idx, cardName: card?.name ?? r.card_id, move: card?.move ?? '', dueAt: r.checkin_due_at };
  });
}

export function answerCheckin(db: Db, userId: string, sessionId: string, positionIdx: number, note: string | null, now: Date): void {
  ownSession(db, userId, sessionId);
  const clean = note?.trim() || null;
  if (clean && clean.length > 2000) throw new SessionError('bad-request', 'Keep the note under 2000 characters.');
  const r = db.prepare('UPDATE session_card SET checkin_note = ?, checkin_at = ? WHERE session_id = ? AND position_idx = ? AND move_accepted = 1 AND checkin_at IS NULL')
    .run(clean, now.toISOString(), sessionId, positionIdx);
  if (r.changes === 0) throw new SessionError('bad-position', 'There is no open check-in for this card: it was never scheduled or is already answered.');
}

export function deleteSession(db: Db, userId: string, sessionId: string): void {
  ownSession(db, userId, sessionId);
  db.prepare('DELETE FROM session WHERE id = ?').run(sessionId);
}

export interface JournalExport { exportedAt: string; sessions: SessionDetail[] }

export function exportJournal(db: Db, userId: string): JournalExport {
  const ids = db.prepare('SELECT id FROM session WHERE user_id = ? ORDER BY created_at').pluck().all(userId) as string[];
  return { exportedAt: new Date().toISOString(), sessions: ids.map((id) => getSessionDetail(db, userId, id)) };
}

export function deleteUserData(db: Db, userId: string): void {
  db.transaction(() => {
    db.prepare('DELETE FROM session WHERE user_id = ?').run(userId);
    db.prepare('DELETE FROM session_start WHERE user_id = ?').run(userId);
    db.prepare('UPDATE rule SET updated_by = NULL, updated_by_name = NULL WHERE updated_by = ?').run(userId);
    db.prepare('UPDATE spread SET updated_by = NULL, updated_by_name = NULL WHERE updated_by = ?').run(userId);
    db.prepare('UPDATE card SET updated_by = NULL, updated_by_name = NULL WHERE updated_by = ?').run(userId);
  })();
}
