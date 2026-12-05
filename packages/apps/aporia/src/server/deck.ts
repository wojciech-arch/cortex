import { randomInt } from 'node:crypto';
import type { Locale } from '@cortex/platform-core';
import type { Db } from '@cortex/platform-db';
import type { CardGroup } from './seed/cards.pl';

export const CONTENT_LOCALE: Locale = 'pl';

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
    AND EXISTS (SELECT 1 FROM card_text t WHERE t.card_id = c.id AND t.locale IN (?, ?)) ORDER BY c.id`).pluck().all(locale, CONTENT_LOCALE) as string[];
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

export function getCardView(db: Db, cardId: string, locale: Locale): CardView | null {
  const q = db.prepare(`SELECT c.id, c."group" AS "group", c.number, t.name, t.subtitle, t.essence, t.potential, t.shadow, t.question, t.move,
      c.image_path AS imagePath
    FROM card c JOIN card_text t ON t.card_id = c.id WHERE c.id = ? AND t.locale = ?`);
  const row = (q.get(cardId, locale) ?? q.get(cardId, CONTENT_LOCALE)) as CardView | undefined;
  return row ?? null;
}

function spreadView(db: Db, row: { id: number; slug: string; card_count: number }, locale: Locale): SpreadView {
  const text = (db.prepare('SELECT name, purpose FROM spread_text WHERE spread_id = ? AND locale = ?').get(row.id, locale)
    ?? db.prepare(`SELECT name, purpose FROM spread_text WHERE spread_id = ? AND locale = 'pl'`).get(row.id)) as { name: string; purpose: string } | undefined;
  let positions = db.prepare('SELECT idx, label, meaning FROM spread_position WHERE spread_id = ? AND locale = ? ORDER BY idx').all(row.id, locale) as SpreadView['positions'];
  if (positions.length !== row.card_count) {
    positions = db.prepare(`SELECT idx, label, meaning FROM spread_position WHERE spread_id = ? AND locale = 'pl' ORDER BY idx`).all(row.id) as SpreadView['positions'];
  }
  return { id: row.id, slug: row.slug, cardCount: row.card_count, name: text?.name ?? row.slug, purpose: text?.purpose ?? '', positions };
}

export function listPublishedSpreads(db: Db, locale: Locale): SpreadView[] {
  const rows = db.prepare(`SELECT id, slug, card_count FROM spread WHERE status = 'published' ORDER BY sort`).all() as { id: number; slug: string; card_count: number }[];
  return rows.map((r) => spreadView(db, r, locale));
}

export function getSpreadBySlug(db: Db, slug: string, locale: Locale): (SpreadView & { status: 'draft' | 'published' }) | null {
  const row = db.prepare('SELECT id, slug, card_count, status FROM spread WHERE slug = ?').get(slug) as { id: number; slug: string; card_count: number; status: 'draft' | 'published' } | undefined;
  return row ? { ...spreadView(db, row, locale), status: row.status } : null;
}

export function getSpreadById(db: Db, id: number, locale: Locale): SpreadView | null {
  const row = db.prepare('SELECT id, slug, card_count FROM spread WHERE id = ?').get(id) as { id: number; slug: string; card_count: number } | undefined;
  return row ? spreadView(db, row, locale) : null;
}
