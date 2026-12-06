import { randomInt } from 'node:crypto';
import type { Locale } from '@cortex/platform-core';
import type { Db } from '@cortex/platform-db';
import { firstFilled, inFallbackOrder } from './fallback';
import type { CardGroup } from './seed/cards.pl';
import { getMainLanguage } from './settings';

/** `name` is the atlas keyword and `subtitle` its tension; retired draft-deck cards keep their own name and subtitle. */
export interface CardView {
  id: string; group: CardGroup; number: number | null;
  name: string; subtitle: string;
  essence: string | null; potential: string | null; shadow: string | null; question: string; move: string | null;
  imagePath: string | null;
}
export interface SpreadView {
  id: number; slug: string; cardCount: number; name: string; purpose: string;
  positions: { idx: number; label: string; meaning: string }[];
}

export class DeckError extends Error {
  constructor(readonly code: 'not-enough-cards' | 'spread-unavailable', message: string) {
    super(message);
    this.name = 'DeckError';
  }
}

export function drawableCardIds(db: Db, locale: Locale): string[] {
  return db.prepare(`SELECT c.id FROM card c WHERE c.status = 'published'
    AND EXISTS (SELECT 1 FROM card_text t WHERE t.card_id = c.id AND t.locale IN (?, ?)) ORDER BY c.id`).pluck().all(locale, getMainLanguage(db)) as string[];
}

/** The slot indexes a new session draws for, in order. */
export function activeSlotIdx(db: Db, spreadId: number): number[] {
  return db.prepare(`SELECT idx FROM spread_slot WHERE spread_id = ? AND status = 'active' ORDER BY idx`).pluck().all(spreadId) as number[];
}

export function drawCards(db: Db, count: number, locale: Locale, pick: (max: number) => number = randomInt): string[] {
  const pool = drawableCardIds(db, locale);
  if (pool.length < count) {
    throw new DeckError('not-enough-cards', `The deck has ${pool.length} published cards in "${locale}" but this spread needs ${count}. Publish more cards or pick a smaller spread.`);
  }
  const drawn: string[] = [];
  for (let i = 0; i < count; i++) drawn.push(pool.splice(pick(pool.length), 1)[0]!);
  return drawn;
}

interface CardTextRow {
  locale: string; name: string; subtitle: string; essence: string | null; potential: string | null; shadow: string | null; question: string; move: string | null;
}

/** Each field falls back on its own: an `en` row with only a name shows that name over the main-language text. */
export function getCardView(db: Db, cardId: string, locale: Locale): CardView | null {
  const card = db.prepare('SELECT id, "group" AS "group", number, image_path AS imagePath FROM card WHERE id = ?').get(cardId) as
    Pick<CardView, 'id' | 'group' | 'number' | 'imagePath'> | undefined;
  if (!card) return null;
  const all = db.prepare('SELECT locale, name, subtitle, essence, potential, shadow, question, move FROM card_text WHERE card_id = ?').all(cardId) as CardTextRow[];
  if (all.length === 0) return null;
  const rows = inFallbackOrder(all, locale, getMainLanguage(db));
  const pick = (field: (r: CardTextRow) => string | null) => firstFilled(rows, field);
  return {
    id: card.id, group: card.group, number: card.number,
    name: pick((r) => r.name) ?? '', subtitle: pick((r) => r.subtitle) ?? '',
    essence: pick((r) => r.essence), potential: pick((r) => r.potential), shadow: pick((r) => r.shadow),
    question: pick((r) => r.question) ?? '', move: pick((r) => r.move),
    imagePath: card.imagePath,
  };
}

interface SpreadRow { id: number; slug: string }
export type SpreadStatus = 'draft' | 'published' | 'archived';

/** `slots` defaults to the active slots; a past session passes its own, so an archived slot keeps its label there. */
function spreadView(db: Db, row: SpreadRow, locale: Locale, slots: readonly number[] = activeSlotIdx(db, row.id)): SpreadView {
  const main = getMainLanguage(db);
  const texts = inFallbackOrder(db.prepare('SELECT locale, name, purpose FROM spread_text WHERE spread_id = ?').all(row.id) as { locale: string; name: string; purpose: string }[], locale, main);
  const all = db.prepare('SELECT idx, locale, label, meaning FROM spread_position WHERE spread_id = ?').all(row.id) as { idx: number; locale: string; label: string; meaning: string }[];
  const positions = slots.map((idx) => {
    const at = inFallbackOrder(all.filter((p) => p.idx === idx), locale, main);
    return { idx, label: firstFilled(at, (p) => p.label) ?? '', meaning: firstFilled(at, (p) => p.meaning) ?? '' };
  });
  return {
    id: row.id, slug: row.slug, cardCount: slots.length,
    name: firstFilled(texts, (t) => t.name) ?? row.slug, purpose: firstFilled(texts, (t) => t.purpose) ?? '', positions,
  };
}

export function listPublishedSpreads(db: Db, locale: Locale): SpreadView[] {
  const rows = db.prepare(`SELECT id, slug FROM spread WHERE status = 'published' ORDER BY sort`).all() as SpreadRow[];
  return rows.map((r) => spreadView(db, r, locale));
}

export function getSpreadBySlug(db: Db, slug: string, locale: Locale): (SpreadView & { status: SpreadStatus }) | null {
  const row = db.prepare('SELECT id, slug, status FROM spread WHERE slug = ?').get(slug) as (SpreadRow & { status: SpreadStatus }) | undefined;
  return row ? { ...spreadView(db, row, locale), status: row.status } : null;
}

export function getSpreadById(db: Db, id: number, locale: Locale, slots?: readonly number[]): SpreadView | null {
  const row = db.prepare('SELECT id, slug FROM spread WHERE id = ?').get(id) as SpreadRow | undefined;
  return row ? spreadView(db, row, locale, slots) : null;
}
