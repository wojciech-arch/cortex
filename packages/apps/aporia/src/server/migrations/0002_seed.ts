import type { Migration } from '@cortex/platform-db';
import { SEED_CARDS } from '../seed/cards.pl';
import { SEED_SPREADS } from '../seed/spreads';

export const m0002: Migration = {
  id: '0002',
  description: 'seed 9 cards and 3 spreads',
  up: (db) => {
    const now = new Date().toISOString();
    const card = db.prepare(`INSERT INTO card (id, "group", number, status, created_at, updated_at) VALUES (?, ?, ?, 'published', ?, ?)`);
    const text = db.prepare('INSERT INTO card_text (card_id, locale, name, subtitle, potential, shadow, question, move) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
    for (const c of SEED_CARDS) {
      card.run(c.id, c.group, c.number, now, now);
      text.run(c.id, 'pl', c.pl.name, c.pl.subtitle, c.pl.potential, c.pl.shadow, c.pl.question, c.pl.move);
    }
    const spread = db.prepare('INSERT INTO spread (slug, card_count, status, sort) VALUES (?, ?, ?, ?)');
    const sText = db.prepare('INSERT INTO spread_text (spread_id, locale, name, purpose) VALUES (?, ?, ?, ?)');
    const pos = db.prepare('INSERT INTO spread_position (spread_id, idx, locale, label, meaning) VALUES (?, ?, ?, ?, ?)');
    SEED_SPREADS.forEach((s, i) => {
      const id = Number(spread.run(s.slug, s.cardCount, s.status, i).lastInsertRowid);
      sText.run(id, 'pl', s.pl.name, s.pl.purpose);
      s.pl.positions.forEach((p, idx) => pos.run(id, idx, 'pl', p.label, p.meaning));
    });
  },
};
