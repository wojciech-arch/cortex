import type { Locale } from '@cortex/platform-core';
import type { Db } from '@cortex/platform-db';
import type { AiMessage, AppAi } from '@cortex/platform-ai';
import type { CardView } from './deck';
import { closeSession, getSessionDetail, SessionError, type SessionDetail } from './sessions';
import { SAFEGUARDS_BLOCK, loadRulesBlock } from './rules';
import { getSettings } from './settings';

export const DIALOG_MODES = ['self', 'spread', 'confront', 'situation'] as const;
export type DialogMode = (typeof DIALOG_MODES)[number];
export interface DialogMessage { mode: DialogMode; role: 'user' | 'ai'; body: string; createdAt: string }
export type DialogResult = { kind: 'reply'; text: string; turnsUsed: number } | { kind: 'crisis' };

/** `atlasInsight` is Atlas's own saved reading of the card, not the user's insight. */
export interface CardLineEntry { positionLabel: string; positionMeaning: string; card: CardView; rejected: boolean; atlasInsight: string | null }

export interface DialogContextInput {
  locale: Locale;
  situation: string;
  spread: { name: string; cardCount: number };
  // No insight field on purpose: the journal (insights included) never reaches the AI, as the in-app notice promises.
  cards: CardLineEntry[];
  mode: DialogMode;
  history: DialogMessage[];
  turnsLeft: number;
  rulesBlock: string;
}

const MODE_LABEL: Record<DialogMode, string> = {
  self: 'Samodzielna refleksja',
  spread: 'Analiza rozkładu',
  confront: 'Konfrontacja',
  situation: 'Odniesienie do sytuacji',
};

const MODE_INSTRUCTION: Record<DialogMode, string> = {
  self: 'Tryb: samodzielna refleksja. Zadawaj wyłącznie pytania, które pomogą użytkownikowi samodzielnie odczytać karty. Nie interpretuj.',
  spread: 'Tryb: analiza rozkładu. Wskaż możliwe związki i napięcia pomiędzy kartami jako hipotezy; dopuść, że nie tworzą jednej narracji.',
  confront: 'Tryb: konfrontacja. Krytycznie przyjrzyj się interpretacji użytkownika; wskaż założenia i alternatywne odczytania.',
  situation: 'Tryb: odniesienie do sytuacji. Wspólnie z użytkownikiem odnieś karty do jego doświadczenia, oddzielając fakty od przypuszczeń.',
};

export const REJECTED_NOTE = 'Użytkownik uznał, że ta karta nie pasuje; przyjmij to bez dociekania przyczyn.';

export function cardLines(entry: CardLineEntry, idx: number): string[] {
  const c = entry.card;
  return [
    `Card ${idx + 1}. Position: ${entry.positionLabel} — ${entry.positionMeaning}`,
    `Card drawn for this position: ${c.name} (${c.subtitle}).`,
    c.essence ? `ESENCJA / essence: ${c.essence}` : '',
    c.potential ? `POTENCJAŁ / potential: ${c.potential}` : '',
    c.shadow ? `CIEŃ / shadow: ${c.shadow}` : '',
    `PYTANIE KONFRONTACYJNE / question: ${c.question}`,
    c.move ? `RUCH / move: ${c.move}` : '',
    entry.rejected ? REJECTED_NOTE : '',
    entry.atlasInsight ? `WGLĄD ATLASU (twoja wcześniejsza odpowiedź) / atlas reading: ${entry.atlasInsight}` : '',
  ];
}

/** `preamble` goes to `ai.run` as is: the platform places it right after its safety rules, above the persona. */
export function buildDialogContext(input: DialogContextInput): { preamble: string; system: string; messages: AiMessage[] } {
  if (!input.rulesBlock.startsWith(SAFEGUARDS_BLOCK)) {
    throw new Error('rulesBlock does not open with the safeguards. Build it with composeRulesBlock/loadRulesBlock so the safeguards open the system text.');
  }
  const system = [
    input.rulesBlock,
    `Spread: ${input.spread.name} (${input.spread.cardCount} ${input.spread.cardCount === 1 ? 'card' : 'cards'}).`,
    ...input.cards.flatMap(cardLines),
    MODE_INSTRUCTION[input.mode],
    input.turnsLeft <= 1
      ? 'This is your last turn in this dialog: close the thread gently and invite the user to write their own insight.'
      : `You have ${input.turnsLeft} turns left in this dialog.`,
  ].filter(Boolean).join('\n');
  return { preamble: SAFEGUARDS_BLOCK, system, messages: dialogMessages(input) };
}

const switchMarker = (mode: DialogMode): AiMessage => ({ role: 'user', content: `(Zmieniam tryb na: ${MODE_LABEL[mode]})` });

// Mode switches are not stored: the marker is derived wherever the mode changes, and adjacent same-role messages
// are joined so the model always sees alternating turns.
function dialogMessages(input: DialogContextInput): AiMessage[] {
  const raw: AiMessage[] = [{ role: 'user', content: input.situation }];
  let prev: DialogMode | null = null;
  for (const m of input.history) {
    if (prev !== null && m.mode !== prev) raw.push(switchMarker(m.mode));
    raw.push({ role: m.role === 'ai' ? 'assistant' : 'user', content: m.body });
    prev = m.mode;
  }
  if (prev !== null && input.mode !== prev) raw.push(switchMarker(input.mode));
  const merged: AiMessage[] = [];
  for (const m of raw) {
    const last = merged.at(-1);
    if (last && last.role === m.role) merged[merged.length - 1] = { role: m.role, content: `${last.content}\n\n${m.content}` };
    else merged.push(m);
  }
  return merged;
}

function toDialogInput(s: SessionDetail, mode: DialogMode, rulesBlock: string): DialogContextInput {
  return {
    // Set at session start: the UI language only when the spread and every drawn card were complete in it.
    locale: s.contentLocale,
    situation: s.situation,
    spread: { name: s.spread.name, cardCount: s.spread.cardCount },
    cards: s.cards.map((c) => {
      const position = s.spread.positions.find((p) => p.idx === c.positionIdx);
      if (!position) throw new SessionError('bad-position', `This session has no position ${c.positionIdx + 1} in its spread. Ask the admin to restore the spread's positions.`);
      return { positionLabel: position.label, positionMeaning: position.meaning, card: c.card, rejected: c.rejected, atlasInsight: c.atlasInsight };
    }),
    mode,
    history: s.dialog,
    turnsLeft: s.dialogTurns - s.dialogTurnsUsed,
    rulesBlock,
  };
}

export function loadDialogInput(db: Db, userId: string, sessionId: string, mode: DialogMode): DialogContextInput {
  return toDialogInput(getSessionDetail(db, userId, sessionId, 'content'), mode, loadRulesBlock(db));
}

const TURN_LIMIT_MESSAGE = 'This dialog has used all its turns. Write your own insight on the cards, or finish the session.';

const inFlight = new Map<string, Promise<DialogResult>>();

function track(sessionId: string, fn: () => Promise<DialogResult>): Promise<DialogResult> {
  const p = fn().finally(() => {
    inFlight.delete(sessionId);
  });
  inFlight.set(sessionId, p);
  return p;
}

const aiTurnsUsed = (db: Db, sessionId: string): number =>
  db.prepare(`SELECT count(*) FROM dialog_message WHERE session_id = ? AND role = 'ai'`).pluck().get(sessionId) as number;

// Cap and open-status are re-checked in the same transaction as the inserts, so a session closed or a cap
// lowered during the AI await cannot leave a stored message behind.
function storeTurn(db: Db, sessionId: string, mode: DialogMode, userBody: string | null, aiText: string, now: Date): number {
  return db.transaction((): number => {
    const status = db.prepare('SELECT status FROM session WHERE id = ?').pluck().get(sessionId);
    if (status !== 'open') throw new SessionError('closed', 'This session was closed while the reply was being written. Start a new one from the home screen.');
    if (aiTurnsUsed(db, sessionId) >= getSettings(db).dialogTurns) throw new SessionError('turn-limit', TURN_LIMIT_MESSAGE);
    const insert = db.prepare('INSERT INTO dialog_message (session_id, mode, role, body, created_at) VALUES (?, ?, ?, ?, ?)');
    if (userBody !== null) insert.run(sessionId, mode, 'user', userBody, now.toISOString());
    insert.run(sessionId, mode, 'ai', aiText, now.toISOString());
    return aiTurnsUsed(db, sessionId);
  })();
}

async function runTurn(db: Db, ai: AppAi, userId: string, sessionId: string, loaded: DialogContextInput, userBody: string | null, now: Date): Promise<DialogResult> {
  const input = userBody === null
    ? loaded
    : { ...loaded, history: [...loaded.history, { mode: loaded.mode, role: 'user' as const, body: userBody, createdAt: now.toISOString() }] };
  const { preamble, system, messages } = buildDialogContext(input);
  // A bare mode switch adds no user text. The opening turn has no text either, but it is the first time the situation is classified.
  const safetyText = userBody === null && loaded.history.length > 0 ? null : undefined;
  const result = await ai.run('reading', { userId, locale: input.locale, preamble, system, messages, safetyText, promptKey: 'persona', maxOutputTokens: 4000 });
  if (result.kind === 'crisis') {
    closeSession(db, userId, sessionId, now, 'crisis');
    return { kind: 'crisis' };
  }
  return { kind: 'reply', text: result.text, turnsUsed: storeTurn(db, sessionId, loaded.mode, userBody, result.text, now) };
}

/** `text` null opens the dialog in `mode`, or switches to `mode` once it has started; null in the active mode is refused. */
export async function dialogTurn(db: Db, ai: AppAi, userId: string, sessionId: string, mode: DialogMode, text: string | null, now: Date): Promise<DialogResult> {
  const s = getSessionDetail(db, userId, sessionId, 'content');
  if (s.status !== 'open') throw new SessionError('closed', 'This session is closed. Start a new one from the home screen.');
  const body = text === null ? null : text.trim();
  if (body !== null && (body.length === 0 || body.length > 2000)) throw new SessionError('bad-request', 'Write a message of 1 to 2000 characters.');
  if (s.cards.some((c) => c.revealedAt === null)) throw new SessionError('not-revealed', 'Odkryj wszystkie karty, zanim zaczniesz dialog.');
  if (mode === 'spread' && s.spread.cardCount < 2) throw new SessionError('spread-needs-two', 'Analiza rozkładu wymaga co najmniej dwóch kart. Wybierz inny tryb.');
  if (body === null && s.dialog.at(-1)?.mode === mode) throw new SessionError('same-mode', 'Ten tryb jest już aktywny. Napisz wiadomość albo wybierz inny tryb.');
  if (s.dialogTurnsUsed >= s.dialogTurns) throw new SessionError('turn-limit', TURN_LIMIT_MESSAGE);
  if (inFlight.has(sessionId)) throw new SessionError('busy', 'Wait for the current reply before sending another message.');
  return track(sessionId, () => runTurn(db, ai, userId, sessionId, toDialogInput(s, mode, loadRulesBlock(db)), body, now));
}
