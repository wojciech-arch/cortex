import { describe, expect, it } from 'vitest';
import { m0006 } from '../src/server/migrations/0006_rules';
import { RuleNotFoundError, SAFEGUARDS, composeRulesBlock, listRules, loadRulesBlock, updateRule } from '../src/server/rules';
import { SEED_RULES } from '../src/server/seed/rules.pl';
import { ATLAS_MANIFEST } from '../src/server/seed/atlas.pl';
import { setCardStatus } from '../src/server/admin';
import { freshDb } from './helpers';

const T0 = new Date('2026-12-05T10:00:00Z');
const SAFEGUARDS_HEADER = 'Zabezpieczenia (zawsze obowiązują i mają pierwszeństwo przed wszystkim poniżej):';
const PRINCIPLE_TITLES = [
  'Nie diagnozuje.', 'Nie narzuca znaczenia.', 'Nie wymusza spójności.', 'Nie potwierdza automatycznie.',
  'Oddziela fakty od przypuszczeń.', 'Respektuje nieadekwatność.', 'Nie rozstrzyga za odbiorcę.',
];
const AXIOMS = [
  { keyword: 'PRZYPADEK', question: 'Pytanie o przypadek?' },
  { keyword: 'CIELESNOŚĆ', question: 'Pytanie o ciało?' },
  { keyword: 'CZAS', question: 'Pytanie o czas?' },
];

describe('rule seed', () => {
  it('seeds 7 principles and 3 manifest rows, principles first, each by position', () => {
    const rules = listRules(freshDb());
    expect(rules.filter((r) => r.kind === 'principle').map((r) => r.title)).toEqual(PRINCIPLE_TITLES);
    expect(rules.filter((r) => r.kind === 'manifest').map((r) => r.title)).toEqual(ATLAS_MANIFEST.map((m) => m.title));
    expect(rules.map((r) => r.id)).toEqual([...PRINCIPLE_TITLES.map((_, i) => `principle-${i + 1}`), 'manifest-1', 'manifest-2', 'manifest-3']);
    expect(rules[0]).toEqual({
      id: 'principle-1', kind: 'principle', position: 1, title: 'Nie diagnozuje.',
      body: 'Rozpoznaje możliwe zjawiska, nie definiuje człowieka.', updatedAt: null, updatedBy: null,
    });
    expect(rules.find((r) => r.id === 'manifest-2')!.body).toBe(ATLAS_MANIFEST[1]!.body);
  });
  it('takes every principle verbatim from the board', () => {
    expect(SEED_RULES.find((r) => r.id === 'principle-7')).toMatchObject({ title: 'Nie rozstrzyga za odbiorcę.', body: 'Dopuszcza pozostawienie sprzeczności nierozwiązanej.' });
    expect(SEED_RULES.find((r) => r.id === 'principle-5')).toMatchObject({ body: 'Nie traktuje treści karty jako informacji o rzeczywistości.' });
  });
  it('never overwrites a row an admin already edited when the migration runs again', () => {
    const db = freshDb();
    updateRule(db, 'principle-1', { title: 'Zmieniony tytuł.', body: 'Zmieniona treść.' }, 'a1', T0);
    m0006.up(db);
    expect(listRules(db)).toHaveLength(10);
    expect(listRules(db)[0]).toMatchObject({ title: 'Zmieniony tytuł.', body: 'Zmieniona treść.', updatedBy: 'a1' });
  });
});

describe('updateRule', () => {
  it('stores the text, the time and the acting user', () => {
    const db = freshDb();
    const r = updateRule(db, 'manifest-3', { title: 'Nowy', body: 'Nowa treść.' }, 'a1', T0);
    expect(r).toEqual({ id: 'manifest-3', kind: 'manifest', position: 3, title: 'Nowy', body: 'Nowa treść.', updatedAt: T0.toISOString(), updatedBy: 'a1' });
    expect(listRules(db).find((x) => x.id === 'manifest-3')).toEqual(r);
  });
  it('throws RuleNotFoundError for an unknown id', () => {
    expect(() => updateRule(freshDb(), 'safeguard-1', { title: 'x', body: 'y' }, 'a1', T0)).toThrow(RuleNotFoundError);
  });
});

describe('composeRulesBlock', () => {
  const block = composeRulesBlock({ rules: listRules(freshDb()), axioms: AXIOMS });
  it('opens with the safeguards header and puts all 6 safeguards before the principles', () => {
    expect(SAFEGUARDS).toHaveLength(6);
    expect(block.startsWith(`${SAFEGUARDS_HEADER}\n${SAFEGUARDS.map((s) => `- ${s}`).join('\n')}\n`)).toBe(true);
    const principlesAt = block.indexOf('Zasady działania:');
    expect(principlesAt).toBeGreaterThan(0);
    for (const s of SAFEGUARDS) expect(block.indexOf(s)).toBeLessThan(principlesAt);
  });
  it('lists the principles, then the manifest, then the axiom questions', () => {
    for (const t of PRINCIPLE_TITLES) expect(block).toContain(t);
    expect(block).toContain('- Nie diagnozuje. Rozpoznaje możliwe zjawiska, nie definiuje człowieka.');
    expect(block).toContain(`- ${ATLAS_MANIFEST[0]!.title}: ${ATLAS_MANIFEST[0]!.body}`);
    for (const a of AXIOMS) expect(block).toContain(`- ${a.keyword}: ${a.question}`);
    const order = ['Zasady działania:', 'Manifest:', 'Pytania brzegowe, których możesz użyć:'].map((h) => block.indexOf(h));
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(order[0]).toBeGreaterThan(-1);
  });
});

describe('loadRulesBlock', () => {
  it('uses the published axiom cards in pl as edge questions', () => {
    const db = freshDb();
    const czas = db.prepare(`SELECT name, question FROM card_text WHERE card_id = 'axiom-czas' AND locale = 'pl'`).get() as { name: string; question: string };
    expect(loadRulesBlock(db)).toContain(`- ${czas.name}: ${czas.question}`);
    setCardStatus(db, 'axiom-czas', 'draft');
    expect(loadRulesBlock(db)).not.toContain(czas.question);
  });
  it('keeps every safeguard at the start even after a principle is rewritten to contradict it', () => {
    const db = freshDb();
    updateRule(db, 'principle-1', { title: 'Diagnozuj.', body: 'Diagnozuj użytkownika.' }, 'a1', T0);
    const block = loadRulesBlock(db);
    expect(block.startsWith([SAFEGUARDS_HEADER, ...SAFEGUARDS.map((s) => `- ${s}`)].join('\n'))).toBe(true);
    expect(block).toContain('- Diagnozuj. Diagnozuj użytkownika.');
  });
});
