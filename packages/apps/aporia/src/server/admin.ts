import type { Locale } from '@cortex/platform-core';
import { LOCALES } from '@cortex/platform-core';
import type { Db } from '@cortex/platform-db';
import type { CardGroup } from './seed/cards.pl';

export interface AdminCardTexts {
  name: string; subtitle: string; archetype: string | null; essence: string | null;
  potential: string | null; shadow: string | null; question: string; move: string | null; authorNotes: string | null;
}
type CardStatus = 'draft' | 'published' | 'retired';
export interface AdminCard { id: string; group: CardGroup; number: number | null; status: CardStatus; texts: Partial<Record<Locale, AdminCardTexts>> }

const GROUPS: readonly CardGroup[] = ['arcana', 'axiom', 'major', 'water', 'air', 'fire', 'earth'];

function requiredFields(group: CardGroup): (keyof AdminCardTexts)[] {
  if (group === 'arcana') return ['name', 'subtitle', 'essence', 'potential', 'shadow', 'question', 'move'];
  if (group === 'axiom') return ['name', 'subtitle', 'essence', 'question'];
  return ['name', 'subtitle', 'potential', 'shadow', 'question', 'move'];
}

const missingFields = (group: CardGroup, t: AdminCardTexts) => requiredFields(group).filter((f) => !t[f]?.trim());

export class AdminError extends Error {
  constructor(readonly code: 'invalid' | 'not-found' | 'precondition', message: string) {
    super(message);
    this.name = 'AdminError';
  }
}

function cardTexts(db: Db, id: string): Partial<Record<Locale, AdminCardTexts>> {
  const rows = db.prepare(`SELECT locale, name, subtitle, archetype, essence, potential, shadow, question, move, author_notes AS authorNotes
    FROM card_text WHERE card_id = ?`).all(id) as (AdminCardTexts & { locale: Locale })[];
  return Object.fromEntries(rows.map(({ locale, ...t }) => [locale, t]));
}

export function listAdminCards(db: Db): AdminCard[] {
  const rows = db.prepare(`SELECT id, "group" AS "group", number, status FROM card
    ORDER BY CASE "group" WHEN 'arcana' THEN 0 WHEN 'axiom' THEN 1 ELSE 2 END, "group", number, id`).all() as Omit<AdminCard, 'texts'>[];
  return rows.map((r) => ({ ...r, texts: cardTexts(db, r.id) }));
}

export function getAdminCard(db: Db, id: string): AdminCard | null {
  const r = db.prepare('SELECT id, "group" AS "group", number, status FROM card WHERE id = ?').get(id) as Omit<AdminCard, 'texts'> | undefined;
  return r ? { ...r, texts: cardTexts(db, id) } : null;
}

const orNull = (v: string | null): string | null => v?.trim() || null;

export function saveCard(db: Db, input: { id: string; group: CardGroup; number: number | null; texts: Partial<Record<Locale, AdminCardTexts>> }, now: Date): AdminCard {
  if (!/^[a-z][a-z0-9-]{1,40}$/.test(input.id)) throw new AdminError('invalid', 'Card id must start with a lowercase letter and use only lowercase letters, digits and hyphens (e.g. "maska").');
  if (!GROUPS.includes(input.group)) throw new AdminError('invalid', `Group must be one of: ${GROUPS.join(', ')}.`);
  if (input.number !== null && (!Number.isInteger(input.number) || input.number < 0 || input.number > 22)) throw new AdminError('invalid', 'Number must be 0–22 or empty.');
  let textCount = 0;
  for (const locale of LOCALES) {
    const t = input.texts[locale];
    if (!t) continue;
    textCount += 1;
    const missing = missingFields(input.group, t);
    if (missing.length) throw new AdminError('invalid', `${locale}: fill in ${missing.join(', ')} or leave the whole language empty.`);
  }
  const existing = getAdminCard(db, input.id);
  if (existing?.status === 'published' && textCount === 0) {
    throw new AdminError('precondition', 'This card is published; unpublish it before removing all of its text.');
  }
  db.transaction(() => {
    const iso = now.toISOString();
    db.prepare(`INSERT INTO card (id, "group", number, status, created_at, updated_at) VALUES (?, ?, ?, 'draft', ?, ?)
      ON CONFLICT (id) DO UPDATE SET "group" = excluded."group", number = excluded.number, updated_at = excluded.updated_at`)
      .run(input.id, input.group, input.number, iso, iso);
    for (const locale of LOCALES) {
      const t = input.texts[locale];
      if (!t) { db.prepare('DELETE FROM card_text WHERE card_id = ? AND locale = ?').run(input.id, locale); continue; }
      db.prepare(`INSERT INTO card_text (card_id, locale, name, subtitle, archetype, essence, potential, shadow, question, move, author_notes)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT (card_id, locale) DO UPDATE SET name = excluded.name, subtitle = excluded.subtitle, archetype = excluded.archetype,
          essence = excluded.essence, potential = excluded.potential, shadow = excluded.shadow, question = excluded.question,
          move = excluded.move, author_notes = excluded.author_notes`)
        .run(input.id, locale, t.name.trim(), t.subtitle.trim(), orNull(t.archetype), orNull(t.essence), orNull(t.potential), orNull(t.shadow),
          t.question.trim(), orNull(t.move), orNull(t.authorNotes));
    }
  })();
  const saved = getAdminCard(db, input.id);
  if (!saved) throw new AdminError('not-found', `Card "${input.id}" could not be saved. Try again.`);
  return saved;
}

export function setCardStatus(db: Db, id: string, status: 'draft' | 'published'): void {
  const card = getAdminCard(db, id);
  if (!card) throw new AdminError('not-found', `No card "${id}". Check the id or create the card first.`);
  if (card.status === 'retired') {
    throw new AdminError('precondition', 'This card is retired from the atlas deck and cannot be published or unpublished. Edit it only for the archive.');
  }
  if (status === 'published' && !Object.values(card.texts).some((t) => missingFields(card.group, t).length === 0)) {
    throw new AdminError('precondition', `Add the complete card text (${requiredFields(card.group).join(', ')}) in at least one language before publishing.`);
  }
  db.prepare('UPDATE card SET status = ? WHERE id = ?').run(status, id);
}

export function deckProgress(db: Db): { arcana: { published: number; target: 22 }; axioms: { published: number; target: 3 } } {
  const published = (group: CardGroup) => db.prepare(`SELECT count(*) FROM card WHERE "group" = ? AND status = 'published'`).pluck().get(group) as number;
  return { arcana: { published: published('arcana'), target: 22 }, axioms: { published: published('axiom'), target: 3 } };
}

export interface SpreadTexts { name: string; purpose: string; positions: { label: string; meaning: string }[] }
export interface AdminSpread { id: number; slug: string; cardCount: number; status: 'draft' | 'published'; sort: number; texts: Partial<Record<Locale, SpreadTexts>> }

export function listAdminSpreads(db: Db): AdminSpread[] {
  const rows = db.prepare('SELECT id, slug, card_count AS cardCount, status, sort FROM spread ORDER BY sort').all() as Omit<AdminSpread, 'texts'>[];
  return rows.map((s) => {
    const texts: Partial<Record<Locale, SpreadTexts>> = {};
    for (const locale of LOCALES) {
      const t = db.prepare('SELECT name, purpose FROM spread_text WHERE spread_id = ? AND locale = ?').get(s.id, locale) as { name: string; purpose: string } | undefined;
      if (!t) continue;
      const positions = db.prepare('SELECT label, meaning FROM spread_position WHERE spread_id = ? AND locale = ? ORDER BY idx').all(s.id, locale) as SpreadTexts['positions'];
      texts[locale] = { ...t, positions };
    }
    return { ...s, texts };
  });
}

export function saveSpreadTexts(db: Db, id: number, locale: Locale, texts: SpreadTexts): void {
  const count = db.prepare('SELECT card_count FROM spread WHERE id = ?').pluck().get(id);
  if (typeof count !== 'number') throw new AdminError('not-found', `No spread ${id}. Reload the spread list.`);
  if (texts.positions.length !== count) throw new AdminError('invalid', `This spread has ${count} cards, so it needs exactly ${count} positions.`);
  if (!texts.name.trim() || texts.positions.some((p) => !p.label.trim() || !p.meaning.trim())) throw new AdminError('invalid', 'Fill in the name and every position label and meaning.');
  db.transaction(() => {
    db.prepare(`INSERT INTO spread_text (spread_id, locale, name, purpose) VALUES (?, ?, ?, ?)
      ON CONFLICT (spread_id, locale) DO UPDATE SET name = excluded.name, purpose = excluded.purpose`).run(id, locale, texts.name.trim(), texts.purpose.trim());
    db.prepare('DELETE FROM spread_position WHERE spread_id = ? AND locale = ?').run(id, locale);
    const ins = db.prepare('INSERT INTO spread_position (spread_id, idx, locale, label, meaning) VALUES (?, ?, ?, ?, ?)');
    texts.positions.forEach((p, idx) => ins.run(id, idx, locale, p.label.trim(), p.meaning.trim()));
  })();
}

export function setSpreadStatus(db: Db, id: number, status: 'draft' | 'published'): void {
  const s = listAdminSpreads(db).find((x) => x.id === id);
  if (!s) throw new AdminError('not-found', `No spread ${id}. Reload the spread list.`);
  if (status === 'published' && s.texts.pl?.positions.length !== s.cardCount) throw new AdminError('precondition', 'Complete the Polish name and positions before publishing.');
  db.prepare('UPDATE spread SET status = ? WHERE id = ?').run(status, id);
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
