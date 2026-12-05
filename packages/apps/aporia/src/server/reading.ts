import type { Locale } from '@cortex/platform-core';
import type { Db } from '@cortex/platform-db';
import type { AiMessage, AppAi } from '@cortex/platform-ai';
import type { CardView } from './deck';
import { aiTurnsUsed, appendMessage, assertOpenPosition, closeSession, getSessionDetail, SessionError } from './sessions';
import { getSettings } from './settings';

export interface ReadingContextInput {
  locale: Locale;
  situation: string;
  spreadName: string;
  position: { label: string; meaning: string };
  card: CardView;
  history: { role: 'user' | 'ai'; body: string }[];
  discussedCards: string[];
  turnsLeft: number;
}

export function buildReadingContext(input: ReadingContextInput): { system: string; messages: AiMessage[] } {
  const c = input.card;
  const opening = input.history.length === 0;
  const system = [
    `Spread: ${input.spreadName}. Position: ${input.position.label} — ${input.position.meaning}`,
    `Card drawn for this position: ${c.name} (${c.subtitle}).`,
    c.essence ? `ESENCJA / essence: ${c.essence}` : '',
    c.potential ? `POTENCJAŁ / potential: ${c.potential}` : '',
    c.shadow ? `CIEŃ / shadow: ${c.shadow}` : '',
    `PYTANIE KONFRONTACYJNE / question: ${c.question}`,
    c.move ? `RUCH / move: ${c.move}` : '',
    input.discussedCards.length ? `Cards already discussed earlier in this session: ${input.discussedCards.join(', ')}.` : '',
    opening
      ? "Step: opening reading. Offer one reading of how this card's potential and shadow might show up in the user's situation, as a hypothesis, and end by asking whether it fits, plus one question."
      : `Step: dialog. Respond to the user's last message. ${input.turnsLeft <= 1 ? 'This is your last turn for this card: close the thread gently and invite the user to write their own insight.' : `You have ${input.turnsLeft} turns left for this card.`}`,
  ].filter(Boolean).join('\n');
  const messages: AiMessage[] = [
    { role: 'user', content: input.situation },
    ...input.history.map((m): AiMessage => ({ role: m.role === 'ai' ? 'assistant' : 'user', content: m.body })),
  ];
  return { system, messages };
}

export function loadReadingInput(db: Db, userId: string, sessionId: string, positionIdx: number): ReadingContextInput {
  const s = getSessionDetail(db, userId, sessionId);
  const card = s.cards.find((x) => x.positionIdx === positionIdx);
  const position = s.spread.positions.find((p) => p.idx === positionIdx);
  if (!card || !position) throw new SessionError('bad-position', `This session has no card at position ${positionIdx + 1}.`);
  return {
    locale: s.locale,
    situation: s.situation,
    spreadName: s.spread.name,
    position: { label: position.label, meaning: position.meaning },
    card: card.card,
    history: card.messages.map((m) => ({ role: m.role, body: m.body })),
    discussedCards: s.cards.filter((x) => x.positionIdx !== positionIdx && x.aiTurns > 0).map((x) => x.card.name),
    turnsLeft: s.turnsPerCard - card.aiTurns,
  };
}

export type ReadingResult = { kind: 'reply'; text: string; aiTurns: number } | { kind: 'crisis' };

const inFlight = new Map<string, Promise<ReadingResult>>();

function track(key: string, fn: () => Promise<ReadingResult>): Promise<ReadingResult> {
  const p = fn().finally(() => {
    inFlight.delete(key);
  });
  inFlight.set(key, p);
  return p;
}

async function askAi(ai: AppAi, userId: string, input: ReadingContextInput) {
  const { system, messages } = buildReadingContext(input);
  return ai.run('reading', { userId, locale: input.locale, system, messages, promptKey: 'persona', maxOutputTokens: 4000 });
}

// Cap and open-status are re-checked in the same transaction as the inserts, so a session closed or a cap
// reached during the AI await cannot leave a stored message behind.
function storeTurn(db: Db, sessionId: string, positionIdx: number, userBody: string | null, aiText: string, now: Date): number {
  return db.transaction((): number => {
    const status = db.prepare('SELECT status FROM session WHERE id = ?').pluck().get(sessionId);
    if (status !== 'open') throw new SessionError('closed', 'This session was closed while the reply was being written. Start a new one from the home screen.');
    if (aiTurnsUsed(db, sessionId, positionIdx) >= getSettings(db).turnsPerCard) {
      throw new SessionError('turn-limit', 'This card has used all its turns. Write your own insight, or move to the next card.');
    }
    if (userBody !== null) appendMessage(db, sessionId, positionIdx, 'user', userBody, now);
    appendMessage(db, sessionId, positionIdx, 'ai', aiText, now);
    return aiTurnsUsed(db, sessionId, positionIdx);
  })();
}

async function runTurn(db: Db, ai: AppAi, userId: string, sessionId: string, positionIdx: number, userBody: string | null, now: Date): Promise<ReadingResult> {
  const loaded = loadReadingInput(db, userId, sessionId, positionIdx);
  const input = userBody === null ? loaded : { ...loaded, history: [...loaded.history, { role: 'user' as const, body: userBody }] };
  const result = await askAi(ai, userId, input);
  if (result.kind === 'crisis') {
    closeSession(db, userId, sessionId, now, 'crisis');
    return { kind: 'crisis' };
  }
  return { kind: 'reply', text: result.text, aiTurns: storeTurn(db, sessionId, positionIdx, userBody, result.text, now) };
}

export async function openReading(db: Db, ai: AppAi, userId: string, sessionId: string, positionIdx: number, now: Date): Promise<ReadingResult> {
  assertOpenPosition(db, userId, sessionId, positionIdx);
  const existing = db.prepare(`SELECT body FROM message WHERE session_id = ? AND position_idx = ? AND role = 'ai' ORDER BY id LIMIT 1`).pluck().get(sessionId, positionIdx);
  if (typeof existing === 'string') return { kind: 'reply', text: existing, aiTurns: aiTurnsUsed(db, sessionId, positionIdx) };
  const key = `${sessionId}:${positionIdx}`;
  const running = inFlight.get(key);
  if (running) return running;
  return track(key, () => runTurn(db, ai, userId, sessionId, positionIdx, null, now));
}

export async function replyToCard(db: Db, ai: AppAi, userId: string, sessionId: string, positionIdx: number, text: string, now: Date): Promise<ReadingResult> {
  assertOpenPosition(db, userId, sessionId, positionIdx);
  const body = text.trim();
  if (body.length === 0 || body.length > 2000) throw new SessionError('bad-request', 'Write a message of 1 to 2000 characters.');
  const used = aiTurnsUsed(db, sessionId, positionIdx);
  if (used === 0) throw new SessionError('bad-position', 'Open the card reading first.');
  if (used >= getSettings(db).turnsPerCard) throw new SessionError('turn-limit', 'This card has used all its turns. Write your own insight, or move to the next card.');
  const key = `${sessionId}:${positionIdx}`;
  if (inFlight.has(key)) throw new SessionError('busy', 'Wait for the current reply before sending another message.');
  return track(key, () => runTurn(db, ai, userId, sessionId, positionIdx, body, now));
}
