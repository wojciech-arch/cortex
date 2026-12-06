import type { Locale } from '@cortex/platform-core';
import type { Db } from '@cortex/platform-db';
import type { AiMessage, AppAi } from '@cortex/platform-ai';
import type { CardView } from './deck';
import { cardLines } from './dialog';
import { SAFEGUARDS_BLOCK, loadRulesBlock } from './rules';
import { closeSession, getSessionDetail, SessionError } from './sessions';

export const ATLAS_INSIGHT_INSTRUCTION =
  'Tryb: Wgląd Atlasu. Wyjaśnij, co ta karta w tej pozycji może znaczyć dla opisanej sytuacji — wyłącznie jako hipotezy, nie jako prawdy. Podaj 2–3 wskazówki, jak można ją odczytać. Zakończ 1–2 pytaniami do samodzielnego wglądu. Nie doradzaj, co zrobić, nie przewiduj przyszłości, nie stawiaj diagnoz, nie odwołuj się do ezoteryki ani mocy kart. Najwyżej około 150 słów.';

export interface AtlasInsightInput {
  locale: Locale;
  situation: string;
  spreadName: string;
  positionLabel: string;
  positionMeaning: string;
  card: CardView;
  rejected: boolean;
  rulesBlock: string;
}

export type AtlasInsightResult = { kind: 'insight'; text: string } | { kind: 'crisis' };

/** The 409 for a card that already has its reading; the route returns `text` so the client can show it. */
export class InsightExistsError extends SessionError {
  constructor(readonly text: string) {
    super('insight-exists', 'This card already has an Atlas insight. It is saved with the card: reload the session to read it.');
  }
}

/** Same contract as `buildDialogContext`: `preamble` goes to `ai.run` as is. Only this card reaches the model; the user's insight never does. */
export function buildAtlasInsightContext(input: AtlasInsightInput): { preamble: string; system: string; messages: AiMessage[] } {
  if (!input.rulesBlock.startsWith(SAFEGUARDS_BLOCK)) {
    throw new Error('rulesBlock does not open with the safeguards. Build it with composeRulesBlock/loadRulesBlock so the safeguards open the system text.');
  }
  const { positionLabel, positionMeaning, card, rejected } = input;
  const system = [
    input.rulesBlock,
    `Spread: ${input.spreadName}.`,
    ...cardLines({ positionLabel, positionMeaning, card, rejected, atlasInsight: null }, 0),
    ATLAS_INSIGHT_INSTRUCTION,
  ].filter(Boolean).join('\n');
  return { preamble: SAFEGUARDS_BLOCK, system, messages: [{ role: 'user', content: input.situation }] };
}

const inFlight = new Map<string, Promise<AtlasInsightResult>>();

function track(key: string, fn: () => Promise<AtlasInsightResult>): Promise<AtlasInsightResult> {
  const p = fn().finally(() => {
    inFlight.delete(key);
  });
  inFlight.set(key, p);
  return p;
}

// Status and emptiness are re-checked in the same transaction as the write, so a session closed during the AI await
// stores nothing.
function storeInsight(db: Db, sessionId: string, positionIdx: number, text: string, now: Date): void {
  db.transaction(() => {
    const status = db.prepare('SELECT status FROM session WHERE id = ?').pluck().get(sessionId);
    if (status !== 'open') throw new SessionError('closed', 'This session was closed while the reading was being written. Start a new one from the home screen.');
    const saved = db.prepare('SELECT atlas_insight FROM session_card WHERE session_id = ? AND position_idx = ?').pluck().get(sessionId, positionIdx);
    if (typeof saved === 'string') throw new InsightExistsError(saved);
    db.prepare('UPDATE session_card SET atlas_insight = ?, atlas_insight_at = ? WHERE session_id = ? AND position_idx = ?')
      .run(text, now.toISOString(), sessionId, positionIdx);
  })();
}

export async function atlasInsight(db: Db, ai: AppAi, userId: string, sessionId: string, positionIdx: number, now: Date): Promise<AtlasInsightResult> {
  const s = getSessionDetail(db, userId, sessionId, 'content');
  if (s.status !== 'open') throw new SessionError('closed', 'This session is closed. Start a new one from the home screen.');
  const entry = s.cards.find((c) => c.positionIdx === positionIdx);
  const position = s.spread.positions.find((p) => p.idx === positionIdx);
  if (!entry || !position) throw new SessionError('bad-position', `This session has no card at position ${positionIdx + 1}.`);
  if (entry.revealedAt === null) throw new SessionError('not-revealed', 'Odkryj kartę, zanim poprosisz o wgląd Atlasu.');
  if (entry.atlasInsight !== null) throw new InsightExistsError(entry.atlasInsight);
  const key = `${sessionId}:${positionIdx}`;
  if (inFlight.has(key)) throw new SessionError('busy', 'Wait for the current reading of this card to finish.');
  return track(key, async () => {
    const { preamble, system, messages } = buildAtlasInsightContext({
      locale: s.contentLocale, situation: s.situation, spreadName: s.spread.name,
      positionLabel: position.label, positionMeaning: position.meaning, card: entry.card, rejected: entry.rejected,
      rulesBlock: loadRulesBlock(db),
    });
    const result = await ai.run('insight', { userId, locale: s.contentLocale, preamble, system, messages, safetyText: undefined, promptKey: 'persona', maxOutputTokens: 1200 });
    if (result.kind === 'crisis') {
      closeSession(db, userId, sessionId, now, 'crisis');
      return { kind: 'crisis' };
    }
    storeInsight(db, sessionId, positionIdx, result.text, now);
    return { kind: 'insight', text: result.text };
  });
}
