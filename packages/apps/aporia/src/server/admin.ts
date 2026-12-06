import type { Locale } from '@cortex/platform-core';
import { LOCALES } from '@cortex/platform-core';
import type { Db } from '@cortex/platform-db';
import { getMainLanguage } from './settings';
import { activeSlotIdx, type SpreadStatus } from './deck';
import { TranslationError, cardTranslationState, requiredCardFields, spreadTranslationState, statesByLocale, type TranslationState } from './translations';
import { AdminError, mainRequired } from './admin-error';
import { ATLAS_CARDS } from './seed/atlas.pl';
import type { CardGroup } from './seed/cards.pl';

export { AdminError };

export interface AdminCardTexts {
  name: string; subtitle: string; archetype: string | null; essence: string | null;
  potential: string | null; shadow: string | null; question: string; move: string | null; authorNotes: string | null;
}
type CardStatus = 'draft' | 'published' | 'retired';
export interface AdminCard {
  id: string; group: CardGroup; number: number | null; status: CardStatus; imagePath: string | null;
  updatedAt: string; updatedBy: string | null; updatedByName: string | null;
  texts: Partial<Record<Locale, AdminCardTexts>>; translations: Record<Locale, TranslationState>;
}

const GROUPS: readonly CardGroup[] = ['arcana', 'axiom', 'major', 'water', 'air', 'fire', 'earth'];

const missingFields = (group: CardGroup, t: AdminCardTexts) => requiredCardFields(group).filter((f) => !t[f]?.trim());

function cardTexts(db: Db, id: string): Partial<Record<Locale, AdminCardTexts>> {
  const rows = db.prepare(`SELECT locale, name, subtitle, archetype, essence, potential, shadow, question, move, author_notes AS authorNotes
    FROM card_text WHERE card_id = ?`).all(id) as (AdminCardTexts & { locale: Locale })[];
  return Object.fromEntries(rows.map(({ locale, ...t }) => [locale, t]));
}

type CardRow = Omit<AdminCard, 'texts' | 'translations'>;
const SELECT_CARD = `SELECT id, "group" AS "group", number, status, image_path AS imagePath, updated_at AS updatedAt,
  updated_by AS updatedBy, updated_by_name AS updatedByName FROM card`;
const withTexts = (db: Db, r: CardRow): AdminCard => ({ ...r, texts: cardTexts(db, r.id), translations: statesByLocale((l) => cardTranslationState(db, r.id, l)) });

export function listAdminCards(db: Db): AdminCard[] {
  const rows = db.prepare(`${SELECT_CARD}
    ORDER BY CASE "group" WHEN 'arcana' THEN 0 WHEN 'axiom' THEN 1 ELSE 2 END, "group", number, id`).all() as CardRow[];
  return rows.map((r) => withTexts(db, r));
}

export function getAdminCard(db: Db, id: string): AdminCard | null {
  const r = db.prepare(`${SELECT_CARD} WHERE id = ?`).get(id) as CardRow | undefined;
  return r ? withTexts(db, r) : null;
}

const orNull = (v: string | null): string | null => v?.trim() || null;

function upsertCardText(db: Db, id: string, locale: Locale, t: AdminCardTexts): void {
  db.prepare(`INSERT INTO card_text (card_id, locale, name, subtitle, archetype, essence, potential, shadow, question, move, author_notes)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT (card_id, locale) DO UPDATE SET name = excluded.name, subtitle = excluded.subtitle, archetype = excluded.archetype,
      essence = excluded.essence, potential = excluded.potential, shadow = excluded.shadow, question = excluded.question,
      move = excluded.move, author_notes = excluded.author_notes`)
    .run(id, locale, t.name.trim(), t.subtitle.trim(), orNull(t.archetype), orNull(t.essence), orNull(t.potential), orNull(t.shadow),
      t.question.trim(), orNull(t.move), orNull(t.authorNotes));
}

function checkCardText(db: Db, group: CardGroup, locale: Locale, t: AdminCardTexts): void {
  if (locale !== getMainLanguage(db)) return;
  const missing = missingFields(group, t);
  if (missing.length) throw mainRequired(missing, locale);
}

const MAX_ARCANA_NUMBER = 99;

function assertNumberFree(db: Db, group: CardGroup, number: number | null, exceptId: string): void {
  if (group !== 'arcana' || number === null) return;
  const owner = db.prepare(`SELECT id FROM card WHERE "group" = 'arcana' AND number = ? AND id != ?`).pluck().get(number, exceptId) as string | undefined;
  if (owner) throw new AdminError('number-taken', `Arcanum number ${number} already belongs to ${owner}. Pick a free number from 1 to ${MAX_ARCANA_NUMBER}.`);
}

const stampCard = (db: Db, id: string, actor: Actor, now: Date): void => {
  db.prepare('UPDATE card SET updated_at = ?, updated_by = ?, updated_by_name = ? WHERE id = ?').run(now.toISOString(), actor.id, actorName(actor), id);
};

/** Saves the card and the languages given in `texts`; a language left out keeps its stored text. `imageId` undefined keeps the symbol, null clears it. */
export function saveCard(db: Db, input: { id: string; group: CardGroup; number: number | null; texts: Partial<Record<Locale, AdminCardTexts>>; imageId?: string | null }, actor: Actor, now: Date): AdminCard {
  if (!/^[a-z][a-z0-9-]{1,40}$/.test(input.id)) throw new AdminError('invalid', 'Card id must start with a lowercase letter and use only lowercase letters, digits and hyphens (e.g. "maska").');
  if (!GROUPS.includes(input.group)) throw new AdminError('invalid', `Group must be one of: ${GROUPS.join(', ')}.`);
  if (input.number !== null && (!Number.isInteger(input.number) || input.number < 1 || input.number > MAX_ARCANA_NUMBER)) throw new AdminError('invalid', `Number must be 1–${MAX_ARCANA_NUMBER} or empty.`);
  assertNumberFree(db, input.group, input.number, input.id);
  const symbol = input.imageId === undefined ? undefined : resolveSymbol(input.imageId);
  for (const locale of LOCALES) {
    const t = input.texts[locale];
    if (t) checkCardText(db, input.group, locale, t);
  }
  db.transaction(() => {
    const iso = now.toISOString();
    db.prepare(`INSERT INTO card (id, "group", number, status, created_at, updated_at) VALUES (?, ?, ?, 'draft', ?, ?)
      ON CONFLICT (id) DO UPDATE SET "group" = excluded."group", number = excluded.number`)
      .run(input.id, input.group, input.number, iso, iso);
    for (const locale of LOCALES) {
      const t = input.texts[locale];
      if (t) upsertCardText(db, input.id, locale, t);
    }
    if (symbol !== undefined) db.prepare('UPDATE card SET image_path = ? WHERE id = ?').run(symbol?.path ?? null, input.id);
    stampCard(db, input.id, actor, now);
  })();
  const saved = getAdminCard(db, input.id);
  if (!saved) throw new AdminError('not-found', `Card "${input.id}" could not be saved. Try again.`);
  return saved;
}

/** Writes one language of an existing card. The main language must be complete; a translation may have blanks. */
export function saveCardText(db: Db, id: string, locale: Locale, texts: AdminCardTexts, actor: Actor, now: Date): AdminCard {
  const card = getAdminCard(db, id);
  if (!card) throw new AdminError('not-found', `No card "${id}". Reload the card list.`);
  checkCardText(db, card.group, locale, texts);
  db.transaction(() => {
    upsertCardText(db, id, locale, texts);
    stampCard(db, id, actor, now);
  })();
  return getAdminCard(db, id) ?? card;
}

export interface CardSymbol { id: string; path: string }

/** Symbols are the 25 files shipped in public/cards, named after the atlas card ids; nothing is uploaded. */
export function listCardSymbols(): CardSymbol[] {
  return ATLAS_CARDS.map((c) => ({ id: c.id, path: `/apps/aporia/cards/${c.id}.svg` }));
}

function resolveSymbol(imageId: string | null): CardSymbol | null {
  if (imageId === null) return null;
  const symbol = listCardSymbols().find((s) => s.id === imageId);
  if (!symbol) throw new AdminError('bad-symbol', 'That symbol is not one of the 25 allowed. Choose one in the symbol picker, or pick "no symbol".');
  return symbol;
}

function cardId(db: Db, group: CardGroup, number: number | null, texts: AdminCardTexts): string {
  if (group === 'arcana') return `arcana-${String(number).padStart(2, '0')}`;
  const base = `axiom-${spreadSlug(texts.name).slice(0, 34).replace(/-+$/, '')}`;
  const taken = new Set(db.prepare('SELECT id FROM card WHERE id = ? OR id LIKE ?').pluck().all(base, `${base}-%`) as string[]);
  let id = base;
  for (let n = 2; taken.has(id); n++) id = `${base}-${n}`;
  return id;
}

/** Adds a draft arcanum or axiom with its main-language text. A blank or missing actor name is stored as null, which the admin UI shows as a deleted user. */
export function createCard(db: Db, input: { group: 'arcana' | 'axiom'; number: number | null; texts: AdminCardTexts; imageId: string | null }, actor: Actor, now: Date): AdminCard {
  const { group, texts } = input;
  const number = group === 'arcana' ? input.number : null;
  if (group === 'arcana' && (number === null || !Number.isInteger(number) || number < 1 || number > MAX_ARCANA_NUMBER)) {
    throw new AdminError('invalid', `An arcanum needs a whole number from 1 to ${MAX_ARCANA_NUMBER}. Enter one that no other arcanum has.`);
  }
  const symbol = resolveSymbol(input.imageId);
  const main = getMainLanguage(db);
  const missing = missingFields(group, texts);
  if (missing.length) throw mainRequired(missing, main);
  assertNumberFree(db, group, number, '');
  const id = cardId(db, group, number, texts);
  if (db.prepare('SELECT 1 FROM card WHERE id = ?').get(id)) {
    throw new AdminError('number-taken', `A card with the id ${id} already exists, so arcanum number ${number} is taken. Pick a free number from 1 to ${MAX_ARCANA_NUMBER}.`);
  }
  const iso = now.toISOString();
  db.transaction(() => {
    db.prepare(`INSERT INTO card (id, "group", number, status, image_path, created_at, updated_at, updated_by, updated_by_name) VALUES (?, ?, ?, 'draft', ?, ?, ?, ?, ?)`)
      .run(id, group, number, symbol?.path ?? null, iso, iso, actor.id, actorName(actor));
    upsertCardText(db, id, main, texts);
  })();
  const created = getAdminCard(db, id);
  if (!created) throw new AdminError('not-found', `Card "${id}" could not be created. Try again.`);
  return created;
}

export type CardStatusChange = 'draft' | 'published' | 'retired';

/** Publishing (and restoring, which is publishing again) needs the main language complete; archiving the last published card is refused. */
export function setCardStatus(db: Db, id: string, status: CardStatusChange, actor: Actor, now: Date): void {
  const card = getAdminCard(db, id);
  if (!card) throw new AdminError('not-found', `No card "${id}". Check the id or create the card first.`);
  if (card.status === status) return;
  if (card.status === 'retired' && status === 'draft') {
    throw new AdminError('precondition', 'An archived card comes back as published. Restore it, then unpublish it if it should wait.');
  }
  if (status === 'published') {
    const main = getMainLanguage(db);
    if (cardTranslationState(db, id, main) !== 'complete') {
      const missing = card.texts[main] ? missingFields(card.group, card.texts[main]) : requiredCardFields(card.group);
      throw new TranslationError('main-incomplete', `Complete the main-language (${main}) text of "${id}" (${missing.join(', ')}) before publishing or restoring it.`, [id], 1);
    }
  }
  if (status !== 'published' && card.status === 'published') {
    const published = db.prepare(`SELECT count(*) FROM card WHERE status = 'published'`).pluck().get() as number;
    if (published <= 1) throw new AdminError('last-card', 'This is the last published card, and archiving or unpublishing it would leave nothing to draw. Publish another card first.');
  }
  db.transaction(() => {
    db.prepare('UPDATE card SET status = ? WHERE id = ?').run(status, id);
    stampCard(db, id, actor, now);
  })();
}

export function deckProgress(db: Db): { arcana: { published: number; target: 22 }; axioms: { published: number; target: 3 } } {
  const published = (group: CardGroup) => db.prepare(`SELECT count(*) FROM card WHERE "group" = ? AND status = 'published'`).pluck().get(group) as number;
  return { arcana: { published: published('arcana'), target: 22 }, axioms: { published: published('axiom'), target: 3 } };
}

export type SlotStatus = 'active' | 'archived';
export interface SlotText { idx: number; label: string; meaning: string }
/** `positions` holds every slot stored in this language, archived ones included, in idx order. */
export interface SpreadTexts { name: string; purpose: string; positions: SlotText[] }
export interface AdminSpread {
  id: number; slug: string; cardCount: number; status: SpreadStatus; sort: number;
  slots: { idx: number; status: SlotStatus }[];
  updatedAt: string | null; updatedBy: string | null; updatedByName: string | null;
  texts: Partial<Record<Locale, SpreadTexts>>; translations: Record<Locale, TranslationState>;
}
/** The admin behind a write. A blank or missing `name` is stored as null, which the admin UI shows as a deleted user. */
export interface Actor { id: string; name?: string }

export const MAX_SLOTS = 10;

type SpreadRow = Omit<AdminSpread, 'slots' | 'texts' | 'translations'>;
const SELECT_SPREAD = `SELECT id, slug, card_count AS cardCount, status, sort,
  updated_at AS updatedAt, updated_by AS updatedBy, updated_by_name AS updatedByName FROM spread`;

function withSlotsAndTexts(db: Db, row: SpreadRow): AdminSpread {
  const texts: Partial<Record<Locale, SpreadTexts>> = {};
  for (const locale of LOCALES) {
    const t = db.prepare('SELECT name, purpose FROM spread_text WHERE spread_id = ? AND locale = ?').get(row.id, locale) as { name: string; purpose: string } | undefined;
    if (!t) continue;
    const positions = db.prepare('SELECT idx, label, meaning FROM spread_position WHERE spread_id = ? AND locale = ? ORDER BY idx').all(row.id, locale) as SlotText[];
    texts[locale] = { ...t, positions };
  }
  const slots = db.prepare('SELECT idx, status FROM spread_slot WHERE spread_id = ? ORDER BY idx').all(row.id) as AdminSpread['slots'];
  return { ...row, slots, texts, translations: statesByLocale((l) => spreadTranslationState(db, row.id, l)) };
}

export function listAdminSpreads(db: Db): AdminSpread[] {
  return (db.prepare(`${SELECT_SPREAD} ORDER BY sort`).all() as SpreadRow[]).map((r) => withSlotsAndTexts(db, r));
}

function adminSpread(db: Db, id: number): AdminSpread {
  const row = db.prepare(`${SELECT_SPREAD} WHERE id = ?`).get(id) as SpreadRow | undefined;
  if (!row) throw new AdminError('not-found', `No spread ${id}. Reload the spread list.`);
  return withSlotsAndTexts(db, row);
}

function requireSpread(db: Db, id: number): { slug: string; status: SpreadStatus } {
  const row = db.prepare('SELECT slug, status FROM spread WHERE id = ?').get(id) as { slug: string; status: SpreadStatus } | undefined;
  if (!row) throw new AdminError('not-found', `No spread ${id}. Reload the spread list.`);
  return row;
}

const actorName = (actor: Actor): string | null => actor.name?.trim() || null;

/** Every spread write ends here, inside its transaction: card_count follows the active slots and the author is stamped. */
function touchSpread(db: Db, id: number, actor: Actor, now: Date): void {
  db.prepare(`UPDATE spread SET card_count = (SELECT count(*) FROM spread_slot WHERE spread_id = ? AND status = 'active'),
    updated_at = ?, updated_by = ?, updated_by_name = ? WHERE id = ?`).run(id, now.toISOString(), actor.id, actorName(actor), id);
}

const tooManySlots = (): AdminError =>
  new AdminError('too-many-slots', `A spread can have at most ${MAX_SLOTS} active positions. Archive one before adding or restoring another.`);

const blankOf = (fields: readonly [string, string][]): string[] => fields.filter(([, v]) => !v.trim()).map(([name]) => name);

function requireMainComplete(db: Db, id: number, slug: string, before: string): void {
  const main = getMainLanguage(db);
  if (spreadTranslationState(db, id, main) === 'complete') return;
  throw new TranslationError('main-incomplete',
    `Complete the main-language (${main}) name, purpose and every active position of "${slug}" before ${before}.`, [slug], 1);
}

const POLISH_LETTERS: Readonly<Record<string, string>> = { ą: 'a', ć: 'c', ę: 'e', ł: 'l', ń: 'n', ó: 'o', ś: 's', ź: 'z', ż: 'z' };

/** Capped at 50 characters, so a `-NN` suffix still fits the 60 the session route accepts. */
export function spreadSlug(name: string): string {
  const slug = name.toLowerCase()
    .replace(/[ąćęłńóśźż]/g, (ch) => POLISH_LETTERS[ch] ?? ch)
    .normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
    .slice(0, 50).replace(/-+$/, '');
  return slug || 'rozklad';
}

function freeSlug(db: Db, base: string): string {
  const taken = new Set(db.prepare('SELECT slug FROM spread WHERE slug = ? OR slug LIKE ?').pluck().all(base, `${base}-%`) as string[]);
  if (!taken.has(base)) return base;
  let n = 2;
  while (taken.has(`${base}-${n}`)) n++;
  return `${base}-${n}`;
}

/** A new spread starts as a draft, in the main language, with one active slot per position (idx 0, 1, …). */
export function createSpread(db: Db, input: { name: string; purpose: string; positions: { label: string; meaning: string }[] }, actor: Actor, now: Date): AdminSpread {
  const main = getMainLanguage(db);
  const n = input.positions.length;
  if (n === 0) throw new AdminError('positions-required', `A new spread needs 1 to ${MAX_SLOTS} positions, each with a label and a meaning in the main language (${main}). Add at least one position.`);
  if (n > MAX_SLOTS) throw new AdminError('too-many-slots', `A spread can have at most ${MAX_SLOTS} active positions, and ${n} were sent. Leave out ${n - MAX_SLOTS}.`);
  const blankPositions = input.positions.flatMap((p, i) => blankOf([[`label ${i + 1}`, p.label], [`meaning ${i + 1}`, p.meaning]]));
  if (blankPositions.length) {
    throw new AdminError('positions-required', `Every position needs a label and a meaning in the main language (${main}): fill in ${blankPositions.join(', ')}.`);
  }
  const blankTexts = blankOf([['name', input.name], ['purpose', input.purpose]]);
  if (blankTexts.length) throw mainRequired(blankTexts, main);
  const id = db.transaction((): number => {
    const sort = (db.prepare('SELECT coalesce(max(sort), 0) FROM spread').pluck().get() as number) + 1;
    const newId = Number(db.prepare(`INSERT INTO spread (slug, card_count, status, sort) VALUES (?, ?, 'draft', ?)`)
      .run(freeSlug(db, spreadSlug(input.name)), n, sort).lastInsertRowid);
    db.prepare('INSERT INTO spread_text (spread_id, locale, name, purpose) VALUES (?, ?, ?, ?)').run(newId, main, input.name.trim(), input.purpose.trim());
    const slot = db.prepare(`INSERT INTO spread_slot (spread_id, idx, status) VALUES (?, ?, 'active')`);
    const text = db.prepare('INSERT INTO spread_position (spread_id, idx, locale, label, meaning) VALUES (?, ?, ?, ?, ?)');
    input.positions.forEach((p, idx) => {
      slot.run(newId, idx);
      text.run(newId, idx, main, p.label.trim(), p.meaning.trim());
    });
    touchSpread(db, newId, actor, now);
    return newId;
  }).immediate();
  return adminSpread(db, id);
}

/** Appends a slot with a never-used idx, so a past session's position keeps its own label. */
export function addSlot(db: Db, spreadId: number, input: { label: string; meaning: string }, actor: Actor, now: Date): AdminSpread {
  const main = getMainLanguage(db);
  const missing = blankOf([['label', input.label], ['meaning', input.meaning]]);
  if (missing.length) throw mainRequired(missing, main);
  db.transaction(() => {
    requireSpread(db, spreadId);
    if (activeSlotIdx(db, spreadId).length >= MAX_SLOTS) throw tooManySlots();
    const idx = db.prepare(`SELECT coalesce(max(idx), -1) + 1 FROM (
      SELECT idx FROM spread_slot WHERE spread_id = ? UNION ALL SELECT idx FROM spread_position WHERE spread_id = ?)`).pluck().get(spreadId, spreadId) as number;
    db.prepare(`INSERT INTO spread_slot (spread_id, idx, status) VALUES (?, ?, 'active')`).run(spreadId, idx);
    db.prepare('INSERT INTO spread_position (spread_id, idx, locale, label, meaning) VALUES (?, ?, ?, ?, ?)').run(spreadId, idx, main, input.label.trim(), input.meaning.trim());
    touchSpread(db, spreadId, actor, now);
  }).immediate();
  return adminSpread(db, spreadId);
}

/** Archiving keeps the slot's texts, so past sessions still show its label. A spread always keeps one active slot. */
export function setSlotStatus(db: Db, spreadId: number, idx: number, status: SlotStatus, actor: Actor, now: Date): void {
  db.transaction(() => {
    const spread = requireSpread(db, spreadId);
    const current = db.prepare('SELECT status FROM spread_slot WHERE spread_id = ? AND idx = ?').pluck().get(spreadId, idx);
    if (current === undefined) throw new AdminError('not-found', `Spread ${spreadId} has no position with idx ${idx}. Reload the spread list.`);
    if (current === status) return;
    const active = activeSlotIdx(db, spreadId).length;
    if (status === 'archived' && active <= 1) {
      throw new AdminError('last-slot', 'This is the last active position of the spread, and a spread needs at least one. Add a new position first, then archive this one.');
    }
    if (status === 'active' && active >= MAX_SLOTS) throw tooManySlots();
    db.prepare('UPDATE spread_slot SET status = ? WHERE spread_id = ? AND idx = ?').run(status, spreadId, idx);
    if (status === 'active' && spread.status === 'published') requireMainComplete(db, spreadId, spread.slug, 'restoring this position, because the spread is published');
    touchSpread(db, spreadId, actor, now);
  }).immediate();
}

/** Writes one language: one text per active slot, keyed by idx. An archived slot's texts are never touched. */
export function saveSpreadTexts(db: Db, id: number, locale: Locale, texts: SpreadTexts, actor: Actor, now: Date): void {
  db.transaction(() => {
    requireSpread(db, id);
    const active = activeSlotIdx(db, id);
    const byIdx = new Map(texts.positions.map((p) => [p.idx, p]));
    if (texts.positions.length !== active.length || !active.every((idx) => byIdx.has(idx))) {
      throw new AdminError('invalid', `This spread has ${active.length} active positions (idx ${active.join(', ')}); send exactly one text for each. Reload the spread list if its positions changed.`);
    }
    if (locale === getMainLanguage(db)) {
      const missing = blankOf([
        ['name', texts.name], ['purpose', texts.purpose],
        ...active.flatMap((idx, i): [string, string][] => [[`label ${i + 1}`, byIdx.get(idx)?.label ?? ''], [`meaning ${i + 1}`, byIdx.get(idx)?.meaning ?? '']]),
      ]);
      if (missing.length) throw mainRequired(missing, locale);
    }
    db.prepare(`INSERT INTO spread_text (spread_id, locale, name, purpose) VALUES (?, ?, ?, ?)
      ON CONFLICT (spread_id, locale) DO UPDATE SET name = excluded.name, purpose = excluded.purpose`).run(id, locale, texts.name.trim(), texts.purpose.trim());
    const upsert = db.prepare(`INSERT INTO spread_position (spread_id, idx, locale, label, meaning) VALUES (?, ?, ?, ?, ?)
      ON CONFLICT (spread_id, idx, locale) DO UPDATE SET label = excluded.label, meaning = excluded.meaning`);
    for (const p of texts.positions) upsert.run(id, p.idx, locale, p.label.trim(), p.meaning.trim());
    touchSpread(db, id, actor, now);
  }).immediate();
}

/** Restoring an archived spread means setting it back to draft or published; publishing needs the main language complete. */
export function setSpreadStatus(db: Db, id: number, status: SpreadStatus, actor: Actor, now: Date): void {
  db.transaction(() => {
    const { slug, status: current } = requireSpread(db, id);
    if (status === 'published') requireMainComplete(db, id, slug, 'publishing it');
    if (status !== 'published' && current === 'published') {
      const published = db.prepare(`SELECT count(*) FROM spread WHERE status = 'published'`).pluck().get() as number;
      if (published <= 1) throw new AdminError('last-spread', 'This is the last published spread, and archiving or unpublishing it would leave members no way to start a session. Publish another spread first.');
    }
    db.prepare('UPDATE spread SET status = ? WHERE id = ?').run(status, id);
    touchSpread(db, id, actor, now);
  }).immediate();
}

export function stats(db: Db, now: Date): { sessionsByDay: { day: string; count: number }[]; completionRate: number; checkinsDue: number; checkinsAnswered: number } {
  const since = new Date(now.getTime() - 30 * 86_400_000).toISOString();
  const sessionsByDay = db.prepare(`SELECT substr(created_at, 1, 10) AS day, count(*) AS count FROM session WHERE created_at >= ? GROUP BY day ORDER BY day`).all(since) as { day: string; count: number }[];
  const total = db.prepare('SELECT count(*) FROM session WHERE created_at >= ?').pluck().get(since) as number;
  const closed = db.prepare(`SELECT count(*) FROM session WHERE created_at >= ? AND status = 'closed'`).pluck().get(since) as number;
  const checkinsDue = db.prepare('SELECT count(*) FROM session_card WHERE move_accepted = 1 AND checkin_at IS NULL AND checkin_due_at <= ?').pluck().get(now.toISOString()) as number;
  const checkinsAnswered = db.prepare('SELECT count(*) FROM session_card WHERE checkin_at IS NOT NULL').pluck().get() as number;
  return { sessionsByDay, completionRate: total === 0 ? 0 : closed / total, checkinsDue, checkinsAnswered };
}
