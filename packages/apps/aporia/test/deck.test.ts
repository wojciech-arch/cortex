import { describe, expect, it } from 'vitest';
import * as deck from '../src/server/deck';
import { DeckError, drawCards, drawableCardIds, getCardView, getSpreadBySlug, listPublishedSpreads } from '../src/server/deck';
import { ATLAS_CARDS } from '../src/server/seed/atlas.pl';
import { getMainLanguage } from '../src/server/settings';
import { freshDb } from './helpers';

const ATLAS_IDS = ATLAS_CARDS.map((c) => c.id).sort();
const RETIRED = ['architekt', 'sedzia', 'obserwator', 'pustka', 'tesknota', 'nadzieja', 'narracja', 'glod', 'koszt'];

describe('deck', () => {
  it('reads the fallback language from the main language setting, not a constant', () => {
    expect(deck).not.toHaveProperty('CONTENT_LOCALE');
    expect(getMainLanguage(freshDb())).toBe('pl');
  });
  it('draws only the 25 published atlas cards, in every locale, never a retired one', () => {
    const db = freshDb();
    expect(drawableCardIds(db, 'pl')).toEqual(ATLAS_IDS);
    expect(drawableCardIds(db, 'en')).toEqual(ATLAS_IDS);
    for (const id of RETIRED) expect(drawableCardIds(db, 'en')).not.toContain(id);
  });
  it('drops a card from the pool once it is unpublished', () => {
    const db = freshDb();
    db.prepare(`UPDATE card SET status = 'draft' WHERE id = 'arcana-05'`).run();
    expect(drawableCardIds(db, 'pl')).not.toContain('arcana-05');
    expect(drawableCardIds(db, 'en')).toHaveLength(24);
  });
  it('draws distinct cards', () => {
    const db = freshDb();
    for (let i = 0; i < 50; i++) {
      const ids = drawCards(db, 5, 'en');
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
    expect(() => drawCards(db, 26, 'pl')).toThrow(DeckError);
    expect(() => drawCards(db, 26, 'pl')).toThrow(/25 published cards.*26/);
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
  it('shows an arcana card as keyword, tension and text, without archetype or author notes', () => {
    const db = freshDb();
    const card = getCardView(db, 'arcana-01', 'en');
    expect(card).toEqual({
      id: 'arcana-01', group: 'arcana', number: 1, name: 'KONSTRUKCJA', subtitle: 'Porządek i nieprzewidywalność',
      essence: 'Nie wszystko, co wymyka się twojej kontroli, wymaga naprawy. Niektóre rzeczy wymagają przestrzeni, której dotąd im nie dajesz.',
      potential: 'Umiejętność tworzenia struktur, rozwiązywania problemów i przekładania idei na rzeczywistość.',
      shadow: 'Przekonanie, że wszystko da się zaprojektować, zoptymalizować i kontrolować. Budowanie systemów zamiast konfrontowania się z tym, czego nie można zmienić.',
      question: 'Co próbujesz naprawić, choć tak naprawdę musisz pogodzić się z tym, że nie masz na to wpływu?',
      move: 'Wybierz jeden problem, do którego ciągle wracasz. Zapisz, co musiałoby się wydarzyć, żeby przestał być problemem, nawet gdyby nic się w nim nie zmieniło.',
      imagePath: '/apps/aporia/cards/arcana-01.svg',
    });
  });
  it('shows an axiom with null potential, shadow and move', () => {
    const db = freshDb();
    expect(getCardView(db, 'axiom-przypadek', 'pl')).toMatchObject({
      group: 'axiom', number: null, name: 'PRZYPADEK', subtitle: 'Kwestionuje konieczność', potential: null, shadow: null, move: null,
      imagePath: '/apps/aporia/cards/axiom-przypadek.svg',
    });
  });
  it('falls back per field: a card with only a name in en shows the en name and the pl essence', () => {
    const db = freshDb();
    db.prepare(`INSERT INTO card_text (card_id, locale, name, subtitle, question) VALUES ('arcana-01', 'en', 'CONSTRUCTION', '', ' ')`).run();
    const pl = getCardView(db, 'arcana-01', 'pl')!;
    const en = getCardView(db, 'arcana-01', 'en')!;
    expect(en).toEqual({ ...pl, name: 'CONSTRUCTION' });
    expect(en.essence).toMatch(/^Nie wszystko, co wymyka się twojej kontroli/);
  });
  it('falls back per field for a spread name, purpose and each position', () => {
    const db = freshDb();
    const id = db.prepare(`SELECT id FROM spread WHERE slug = 'slepy-punkt'`).pluck().get() as number;
    db.prepare(`INSERT INTO spread_text (spread_id, locale, name, purpose) VALUES (?, 'en', 'Blind spot', '')`).run(id);
    db.prepare(`INSERT INTO spread_position (spread_id, idx, locale, label, meaning) VALUES (?, 1, 'en', 'What I miss', '')`).run(id);
    const en = getSpreadBySlug(db, 'slepy-punkt', 'en')!;
    expect(en.name).toBe('Blind spot');
    expect(en.purpose).toBe('Gdy własna interpretacja wydaje się wyjątkowo oczywista.');
    expect(en.positions).toEqual([
      { idx: 0, label: 'Co zakładam', meaning: 'Założenie, które przyjmuję bez sprawdzania.' },
      { idx: 1, label: 'What I miss', meaning: 'To, co moja obecna narracja pomija.' },
      { idx: 2, label: 'Co mogę sprawdzić', meaning: 'Obserwacja lub eksperyment, który przetestuje założenie.' },
    ]);
  });
});
