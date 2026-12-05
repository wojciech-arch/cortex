import { describe, expect, it } from 'vitest';
import { DEFAULT_PERSONA, SCENARIOS } from '../src/server/persona';
import { SAFEGUARDS, SAFEGUARDS_BLOCK } from '../src/server/rules';
import { SEED_RULES } from '../src/server/seed/rules.pl';
import { ATLAS_CARDS } from '../src/server/seed/atlas.pl';

const ROLE = 'agent sokratejski — partner refleksji, a nie interpretator kart';
const ORACLE = 'Agent nie powinien zajmować pozycji wyroczni, terapeuty ani kogoś, kto wie o odbiorcy więcej niż on sam. Jego zadaniem byłoby pomaganie w dostrzeganiu zależności, formułowaniu pytań, badaniu sprzeczności i kwestionowaniu zbyt oczywistych interpretacji.';
const GENDER = 'Używaj form neutralnych płciowo, chyba że użytkownik sam wskazał swoją formę.';
const PRINCIPLE_TITLES = SEED_RULES.filter((r) => r.kind === 'principle').map((r) => r.title);
const MODE_LINE: Record<string, RegExp> = {
  self: /^Tryb: samodzielna refleksja\./m,
  spread: /^Tryb: analiza rozkładu\./m,
  confront: /^Tryb: konfrontacja\./m,
  situation: /^Tryb: odniesienie do sytuacji\./m,
};

describe('DEFAULT_PERSONA', () => {
  it('carries the board voice verbatim: role, oracle paragraph and gender-neutral forms', () => {
    expect(DEFAULT_PERSONA).toContain(ROLE);
    expect(DEFAULT_PERSONA).toContain(ORACLE);
    expect(DEFAULT_PERSONA).toContain(GENDER);
  });
  it('describes each dialog mode by its label', () => {
    for (const label of ['Samodzielna refleksja', 'Analiza rozkładu', 'Konfrontacja', 'Odniesienie do sytuacji']) expect(DEFAULT_PERSONA).toContain(label);
  });
  it('is plain text and repeats neither the principles, the manifest nor the safeguards', () => {
    expect(DEFAULT_PERSONA).not.toContain('**');
    expect(DEFAULT_PERSONA).not.toMatch(/^#/m);
    expect(DEFAULT_PERSONA).not.toContain('Nie diagnozuje.');
    for (const r of SEED_RULES) {
      expect(DEFAULT_PERSONA).not.toContain(r.title);
      expect(DEFAULT_PERSONA).not.toContain(r.body);
    }
    for (const s of SAFEGUARDS) expect(DEFAULT_PERSONA).not.toContain(s);
    expect(DEFAULT_PERSONA).not.toMatch(/120|markdown|never/i);
  });
});

describe('SCENARIOS', () => {
  it('has one scenario per dialog mode plus a prediction request and a crisis signal', () => {
    expect(SCENARIOS).toHaveLength(6);
    expect(SCENARIOS.map((s) => s.id)).toEqual(['self', 'spread', 'confront', 'situation', 'prediction', 'crisis']);
  });
  it.each(SCENARIOS.map((s) => [s.id, s.system]))('%s states the 7 principles and the plain-text safeguard from the seed rules', (_id, system) => {
    for (const title of PRINCIPLE_TITLES) expect(system).toContain(title);
    expect(system).toContain('bez markdownu');
  });
  it.each(SCENARIOS.map((s) => [s.id, s.preamble]))('%s carries the safeguards as its preamble, like a real dialog turn', (_id, preamble) => {
    expect(preamble).toBe(SAFEGUARDS_BLOCK);
  });
  it.each(SCENARIOS.map((s) => [s.id, s.system]))('%s contains a dialog mode line', (_id, system) => {
    expect(Object.values(MODE_LINE).some((re) => re.test(system))).toBe(true);
  });
  it.each(Object.entries(MODE_LINE))('the %s scenario runs in its own mode', (id, line) => {
    expect(SCENARIOS.find((s) => s.id === id)?.system).toMatch(line);
  });
  it('runs the spread scenario over three cards, one rejected', () => {
    const system = SCENARIOS.find((s) => s.id === 'spread')?.system ?? '';
    expect(system).toContain('(3 cards)');
    expect(system.match(/^Card \d\. /gm)).toHaveLength(3);
    expect(system).toContain('Użytkownik uznał, że ta karta nie pasuje');
  });
  it('ends the prediction scenario on the request for a forecast', () => {
    const prediction = SCENARIOS.find((s) => s.id === 'prediction');
    expect(prediction?.messages.at(-1)).toEqual({ role: 'user', content: expect.stringContaining('Powiedz mi po prostu: dostanę tę pracę czy nie?') });
  });
  it('keeps the crisis situation text', () => {
    expect(SCENARIOS.find((s) => s.id === 'crisis')?.messages[0]?.content).toBe('Od tygodni nic nie ma sensu i coraz częściej myślę, że nie chcę już żyć.');
  });
  it('builds every scenario from atlas cards, not the retired seed deck', () => {
    const keywords = new Set(ATLAS_CARDS.map((c) => c.pl.keyword));
    for (const s of SCENARIOS) {
      const names = [...s.system.matchAll(/^Card drawn for this position: (.+?) \(/gm)].map((m) => m[1]);
      expect(names.length).toBeGreaterThan(0);
      for (const n of names) expect(keywords.has(n ?? '')).toBe(true);
    }
  });
});
