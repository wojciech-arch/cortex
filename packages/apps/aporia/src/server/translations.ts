import { LOCALES, type Locale } from '@cortex/platform-core';
import type { Db } from '@cortex/platform-db';
import { activeSlotIdx } from './deck';
import { isFilled } from './fallback';
import { getMainLanguage } from './settings';

export type TranslationState = 'complete' | 'partial' | 'missing';

/** `ids` are the first incomplete items (card ids, spread slugs, rule ids); `total` counts all of them. */
export class TranslationError extends Error {
  constructor(readonly code: 'main-incomplete', message: string, readonly ids: readonly string[], readonly total: number) {
    super(message);
    this.name = 'TranslationError';
  }
}

export function statesByLocale(state: (locale: Locale) => TranslationState): Record<Locale, TranslationState> {
  return Object.fromEntries(LOCALES.map((l) => [l, state(l)])) as Record<Locale, TranslationState>;
}

/** A row whose required fields are all blank counts as missing, the same as no row. */
function stateOf(required: readonly (string | null | undefined)[]): TranslationState {
  const n = required.filter(isFilled).length;
  if (n === 0) return 'missing';
  return n === required.length ? 'complete' : 'partial';
}

export type CardTextField = 'name' | 'subtitle' | 'essence' | 'potential' | 'shadow' | 'question' | 'move';
const CARD_REQUIRED: readonly CardTextField[] = ['name', 'subtitle', 'essence', 'question'];
const ARCANA_REQUIRED: readonly CardTextField[] = [...CARD_REQUIRED, 'potential', 'shadow', 'move'];

/** The one list of fields a card must have in the main language: arcana need all seven, every other group (axioms and the retired draft deck) the base four. */
export const requiredCardFields = (group: unknown): readonly CardTextField[] => (group === 'arcana' ? ARCANA_REQUIRED : CARD_REQUIRED);

export function cardTranslationState(db: Db, cardId: string, locale: Locale): TranslationState {
  const group = db.prepare('SELECT "group" FROM card WHERE id = ?').pluck().get(cardId);
  const row = db.prepare('SELECT name, subtitle, essence, potential, shadow, question, move FROM card_text WHERE card_id = ? AND locale = ?')
    .get(cardId, locale) as Record<CardTextField, string | null> | undefined;
  return stateOf(requiredCardFields(group).map((f) => row?.[f]));
}

export function spreadTranslationState(db: Db, spreadId: number, locale: Locale): TranslationState {
  const text = db.prepare('SELECT name, purpose FROM spread_text WHERE spread_id = ? AND locale = ?').get(spreadId, locale) as { name: string; purpose: string } | undefined;
  const rows = db.prepare('SELECT idx, label, meaning FROM spread_position WHERE spread_id = ? AND locale = ?').all(spreadId, locale) as { idx: number; label: string; meaning: string }[];
  const byIdx = new Map(rows.map((r) => [r.idx, r]));
  const slots = activeSlotIdx(db, spreadId).flatMap((idx) => [byIdx.get(idx)?.label, byIdx.get(idx)?.meaning]);
  return stateOf([text?.name, text?.purpose, ...slots]);
}

export function ruleTranslationState(db: Db, ruleId: string, locale: Locale): TranslationState {
  const row = db.prepare('SELECT title, body FROM rule_text WHERE rule_id = ? AND locale = ?').get(ruleId, locale) as { title: string; body: string } | undefined;
  return stateOf([row?.title, row?.body]);
}

const publishedCardIds = (db: Db): string[] => db.prepare(`SELECT id FROM card WHERE status = 'published' ORDER BY id`).pluck().all() as string[];
const publishedSpreads = (db: Db): { id: number; slug: string }[] =>
  db.prepare(`SELECT id, slug FROM spread WHERE status = 'published' ORDER BY sort`).all() as { id: number; slug: string }[];

/** Ids of published cards (by id), published spreads (by slug) and rules (by id) not complete in `locale`. */
export function incompleteInLanguage(db: Db, locale: Locale): string[] {
  const rules = db.prepare(`SELECT id FROM rule WHERE status = 'active' ORDER BY CASE kind WHEN 'principle' THEN 0 ELSE 1 END, position`).pluck().all() as string[];
  return [
    ...publishedCardIds(db).filter((id) => cardTranslationState(db, id, locale) !== 'complete'),
    ...publishedSpreads(db).filter((s) => spreadTranslationState(db, s.id, locale) !== 'complete').map((s) => s.slug),
    ...rules.filter((id) => ruleTranslationState(db, id, locale) !== 'complete'),
  ];
}

/** True when a `locale` user would see main-language text somewhere in the published deck or spreads. */
export function deckFallback(db: Db, locale: Locale): boolean {
  if (locale === getMainLanguage(db)) return false;
  return publishedCardIds(db).some((id) => cardTranslationState(db, id, locale) !== 'complete')
    || publishedSpreads(db).some((s) => spreadTranslationState(db, s.id, locale) !== 'complete');
}

/** The UI locale when the spread and every drawn card are complete in it, otherwise the main language. */
export function sessionContentLocale(db: Db, uiLocale: Locale, spreadId: number, cardIds: readonly string[]): Locale {
  const main = getMainLanguage(db);
  if (uiLocale === main) return main;
  const complete = spreadTranslationState(db, spreadId, uiLocale) === 'complete'
    && cardIds.every((id) => cardTranslationState(db, id, uiLocale) === 'complete');
  return complete ? uiLocale : main;
}
