import { describe, expect, it } from 'vitest';
import { activeSlotIdx, drawableCardIds, getCardView, getSpreadBySlug } from '../src/server/deck';
import { listRules } from '../src/server/rules';
import { getMainLanguage, setMainLanguage } from '../src/server/settings';
import { TranslationError, cardTranslationState, ruleTranslationState, spreadTranslationState } from '../src/server/translations';
import { freshDb, translateAll } from './helpers';

type Db = ReturnType<typeof freshDb>;

const copyCard = (db: Db, id: string, locale: 'en') =>
  db.prepare(`INSERT INTO card_text (card_id, locale, name, subtitle, archetype, essence, potential, shadow, question, move, author_notes)
    SELECT card_id, ?, name, subtitle, archetype, essence, potential, shadow, question, move, author_notes FROM card_text WHERE card_id = ? AND locale = 'pl'`).run(locale, id);
const spreadId = (db: Db, slug: string) => db.prepare('SELECT id FROM spread WHERE slug = ?').pluck().get(slug) as number;
const copySpread = (db: Db, id: number) => {
  db.prepare(`INSERT INTO spread_text (spread_id, locale, name, purpose) SELECT spread_id, 'en', name, purpose FROM spread_text WHERE spread_id = ? AND locale = 'pl'`).run(id);
  db.prepare(`INSERT INTO spread_position (spread_id, idx, locale, label, meaning) SELECT spread_id, idx, 'en', label, meaning FROM spread_position WHERE spread_id = ? AND locale = 'pl'`).run(id);
};

describe('cardTranslationState', () => {
  it('is complete in pl, missing in en without a row, partial with one required field empty, complete once filled', () => {
    const db = freshDb();
    expect(cardTranslationState(db, 'arcana-01', 'pl')).toBe('complete');
    expect(cardTranslationState(db, 'arcana-01', 'en')).toBe('missing');
    copyCard(db, 'arcana-01', 'en');
    expect(cardTranslationState(db, 'arcana-01', 'en')).toBe('complete');
    db.prepare(`UPDATE card_text SET move = NULL WHERE card_id = 'arcana-01' AND locale = 'en'`).run();
    expect(cardTranslationState(db, 'arcana-01', 'en')).toBe('partial');
    db.prepare(`UPDATE card_text SET move = 'x', essence = '  ' WHERE card_id = 'arcana-01' AND locale = 'en'`).run();
    expect(cardTranslationState(db, 'arcana-01', 'en')).toBe('partial');
  });
  it('counts an axiom with no potential, shadow or move as complete, and its empty essence as partial', () => {
    const db = freshDb();
    copyCard(db, 'axiom-czas', 'en');
    expect(db.prepare(`SELECT potential, shadow, move FROM card_text WHERE card_id = 'axiom-czas' AND locale = 'en'`).get()).toEqual({ potential: null, shadow: null, move: null });
    expect(cardTranslationState(db, 'axiom-czas', 'en')).toBe('complete');
    db.prepare(`UPDATE card_text SET essence = NULL WHERE card_id = 'axiom-czas' AND locale = 'en'`).run();
    expect(cardTranslationState(db, 'axiom-czas', 'en')).toBe('partial');
  });
  it('counts a row with every required field blank as missing', () => {
    const db = freshDb();
    db.prepare(`INSERT INTO card_text (card_id, locale, name, subtitle, question) VALUES ('arcana-02', 'en', '', '', '')`).run();
    expect(cardTranslationState(db, 'arcana-02', 'en')).toBe('missing');
  });
});

describe('spreadTranslationState', () => {
  it('needs the name, the purpose and a label and meaning for every active slot', () => {
    const db = freshDb();
    const id = spreadId(db, 'slepy-punkt');
    expect(activeSlotIdx(db, id)).toEqual([0, 1, 2]);
    expect(spreadTranslationState(db, id, 'pl')).toBe('complete');
    expect(spreadTranslationState(db, id, 'en')).toBe('missing');
    copySpread(db, id);
    expect(spreadTranslationState(db, id, 'en')).toBe('complete');
    db.prepare(`UPDATE spread_position SET meaning = '' WHERE spread_id = ? AND locale = 'en' AND idx = 2`).run(id);
    expect(spreadTranslationState(db, id, 'en')).toBe('partial');
    db.prepare(`DELETE FROM spread_position WHERE spread_id = ? AND locale = 'en'`).run(id);
    expect(spreadTranslationState(db, id, 'en')).toBe('partial');
  });
});

describe('ruleTranslationState', () => {
  it('needs the title and the body', () => {
    const db = freshDb();
    expect(ruleTranslationState(db, 'principle-1', 'pl')).toBe('complete');
    expect(ruleTranslationState(db, 'principle-1', 'en')).toBe('missing');
    db.prepare(`INSERT INTO rule_text (rule_id, locale, title, body) VALUES ('principle-1', 'en', 'Does not diagnose.', '')`).run();
    expect(ruleTranslationState(db, 'principle-1', 'en')).toBe('partial');
    db.prepare(`UPDATE rule_text SET body = 'Recognises phenomena.' WHERE rule_id = 'principle-1' AND locale = 'en'`).run();
    expect(ruleTranslationState(db, 'principle-1', 'en')).toBe('complete');
  });
});

describe('main language', () => {
  it('defaults to pl', () => {
    expect(getMainLanguage(freshDb())).toBe('pl');
  });
  it('refuses en while a published card is missing in en, naming at most five ids', () => {
    const db = translateAll(freshDb(), 'en');
    db.prepare(`DELETE FROM card_text WHERE card_id = 'arcana-07' AND locale = 'en'`).run();
    const err = (() => { try { setMainLanguage(db, 'en'); } catch (e) { return e; } return null; })();
    expect(err).toBeInstanceOf(TranslationError);
    expect(err).toMatchObject({ code: 'main-incomplete' });
    expect((err as Error).message).toContain('arcana-07');
    expect(getMainLanguage(db)).toBe('pl');

    db.prepare(`DELETE FROM card_text WHERE locale = 'en'`).run();
    const many = (() => { try { setMainLanguage(db, 'en'); } catch (e) { return e as Error; } return null; })();
    expect(many?.message).toMatch(/arcana-01, arcana-02, arcana-03, arcana-04, arcana-05 and 20 more/);
  });
  it('refuses en while a published spread or a rule is incomplete in en', () => {
    const db = translateAll(freshDb(), 'en');
    db.prepare(`UPDATE rule_text SET body = '' WHERE rule_id = 'manifest-2' AND locale = 'en'`).run();
    expect(() => setMainLanguage(db, 'en')).toThrow(/manifest-2/);
    db.prepare(`UPDATE rule_text SET body = 'b' WHERE rule_id = 'manifest-2' AND locale = 'en'`).run();
    db.prepare(`DELETE FROM spread_text WHERE locale = 'en' AND spread_id = ?`).run(spreadId(db, 'pojedynczy-wglad'));
    expect(() => setMainLanguage(db, 'en')).toThrow(/pojedynczy-wglad/);
  });
  it('ignores draft and retired cards, which never reach a new session', () => {
    const db = translateAll(freshDb(), 'en');
    db.prepare(`DELETE FROM card_text WHERE locale = 'en' AND card_id IN ('architekt', 'arcana-03')`).run();
    db.prepare(`UPDATE card SET status = 'draft' WHERE id = 'arcana-03'`).run();
    setMainLanguage(db, 'en');
    expect(getMainLanguage(db)).toBe('en');
  });
  it('switches once everything is complete and then falls back to the new main language', () => {
    const db = translateAll(freshDb(), 'en');
    db.prepare(`UPDATE rule_text SET title = 'Does not diagnose.' WHERE rule_id = 'principle-1' AND locale = 'en'`).run();
    db.prepare(`INSERT INTO card (id, "group", number, status, created_at, updated_at) VALUES ('arcana-en', 'arcana', null, 'published', 'now', 'now')`).run();
    db.prepare(`INSERT INTO card_text (card_id, locale, name, subtitle, essence, potential, shadow, question, move)
      VALUES ('arcana-en', 'en', 'N', 'S', 'E', 'P', 'Sh', 'Q?', 'M')`).run();
    expect(drawableCardIds(db, 'pl')).not.toContain('arcana-en');
    expect(listRules(db)[0]!.title).toBe('Nie diagnozuje.');
    setMainLanguage(db, 'en');
    expect(getMainLanguage(db)).toBe('en');
    expect(db.prepare(`SELECT value FROM settings_text WHERE key = 'main_language'`).pluck().get()).toBe('en');
    expect(drawableCardIds(db, 'pl')).toContain('arcana-en');
    expect(getCardView(db, 'arcana-en', 'pl')?.name).toBe('N');
    expect(listRules(db)[0]!.title).toBe('Does not diagnose.');
  });
  it('keeps a retired card and a draft spread that exist only in pl readable after the switch', () => {
    const db = translateAll(freshDb(), 'en');
    db.prepare(`DELETE FROM card_text WHERE locale = 'en' AND card_id = 'architekt'`).run();
    db.prepare(`DELETE FROM spread_text WHERE locale = 'en' AND spread_id = ?`).run(spreadId(db, 'slepy-punkt'));
    setMainLanguage(db, 'en');
    expect(getCardView(db, 'architekt', 'en')?.name).toBe('Architekt');
    expect(getSpreadBySlug(db, 'slepy-punkt', 'en')?.name).toBe('Ślepy punkt');
  });
  it('leaves the stored value alone when it is the current main language', () => {
    const db = freshDb();
    db.prepare(`UPDATE card_text SET essence = NULL WHERE card_id = 'arcana-01' AND locale = 'pl'`).run();
    expect(() => setMainLanguage(db, 'pl')).not.toThrow();
  });
});
