import { describe, expect, it } from 'vitest';
import { DeckError, drawCards, drawableCardIds, getCardView, getSpreadBySlug, listPublishedSpreads } from '../src/server/deck';
import { freshDb } from './helpers';

describe('deck', () => {
  it('only published cards with text in the locale are drawable', () => {
    const db = freshDb();
    expect(drawableCardIds(db, 'pl')).toHaveLength(9);
    expect(drawableCardIds(db, 'en')).toHaveLength(0);
    db.prepare(`UPDATE card SET status = 'draft' WHERE id = 'koszt'`).run();
    expect(drawableCardIds(db, 'pl')).not.toContain('koszt');
  });
  it('draws distinct cards', () => {
    const db = freshDb();
    for (let i = 0; i < 50; i++) {
      const ids = drawCards(db, 5, 'pl');
      expect(new Set(ids).size).toBe(5);
    }
  });
  it('uses the injected picker (deterministic test)', () => {
    const db = freshDb();
    const all = drawableCardIds(db, 'pl');
    expect(drawCards(db, 2, 'pl', () => 0)).toEqual([all[0], all[1]]);
  });
  it('not enough cards', () => {
    const db = freshDb();
    expect(() => drawCards(db, 1, 'en')).toThrow(DeckError);
    expect(() => drawCards(db, 10, 'pl')).toThrow(/9 published cards.*10/);
  });
  it('lists only published spreads with positions', () => {
    const db = freshDb();
    const s = listPublishedSpreads(db, 'pl');
    expect(s.map((x) => x.slug)).toEqual(['pojedynczy-wglad']);
    expect(s[0]!.positions).toEqual([{ idx: 0, label: 'Perspektywa', meaning: 'Soczewka, przez którą warto spojrzeć na sytuację.' }]);
  });
  it('falls back to Polish text for spreads and cards', () => {
    const db = freshDb();
    expect(getSpreadBySlug(db, 'slepy-punkt', 'en')?.name).toBe('Ślepy punkt');
    expect(getCardView(db, 'architekt', 'en')?.name).toBe('Architekt');
  });
});
