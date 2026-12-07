import { describe, expect, it } from 'vitest';
import { SAFETY_CHECK_SYSTEM, parseSafetyVerdict } from '../src/safety';
import { createScriptedCallModel } from '../src/fake-model';
import type { ModelRequest } from '../src/types';

const base: ModelRequest = { provider: 'anthropic', modelId: 'fake', system: 'persona', messages: [{ role: 'user', content: 'Cześć' }], maxOutputTokens: 100 };

describe('createScriptedCallModel', () => {
  it('answers the safety check with a verdict the parser reads as ok', async () => {
    const res = await createScriptedCallModel()({ ...base, system: SAFETY_CHECK_SYSTEM });
    expect(parseSafetyVerdict(res.text)).toBe('ok');
  });
  it('answers every other request with a Polish reply of two sentences ending in one question', async () => {
    const res = await createScriptedCallModel()(base);
    expect(res.text.match(/[.?!](\s|$)/g)).toHaveLength(2);
    expect(res.text.match(/\?/g)).toHaveLength(1);
    expect(res.text.endsWith('?')).toBe(true);
    expect(res.finishReason).toBe('stop');
  });
  it('is deterministic', async () => {
    const model = createScriptedCallModel();
    expect(await model(base)).toEqual(await model(base));
  });
  it('answers the between case-file task with case-file JSON that holds no safety signal', async () => {
    const res = await createScriptedCallModel()({ ...base, system: 'Rules.\n\nTask: update the hidden case file.\n\nCurrent case file (JSON):\n{}' });
    const file = JSON.parse(res.text) as { version: number; openAreas: unknown[]; safetySignals: unknown[] };
    expect(file.openAreas.length).toBeGreaterThan(0);
    expect(file.safetySignals).toEqual([]);
    expect(res.finishReason).toBe('stop');
  });
  it('answers the between story task with story JSON', async () => {
    const res = await createScriptedCallModel()({ ...base, system: 'Rules.\n\nTask: write the shared story.\n\nCase file:\n{}' });
    expect(Object.keys(JSON.parse(res.text) as object).sort()).toEqual(['differing', 'feelings', 'oneSided', 'shared']);
  });
  it('answers the Wgląd Atlasu instruction with a Polish reading: hypotheses, 2 to 3 clues and 1 to 2 questions', async () => {
    const res = await createScriptedCallModel()({ ...base, system: 'Zasady.\nTryb: Wgląd Atlasu. Wyjaśnij.' });
    expect(res.text).not.toBe((await createScriptedCallModel()(base)).text);
    expect(res.text).toMatch(/może/);
    expect(res.text.match(/^- /gm)?.length).toBeGreaterThanOrEqual(2);
    expect(res.text.match(/^- /gm)?.length).toBeLessThanOrEqual(3);
    expect(res.text.match(/\?/g)?.length).toBeGreaterThanOrEqual(1);
    expect(res.text.match(/\?/g)?.length).toBeLessThanOrEqual(2);
    expect(res.text.split(/\s+/).length).toBeLessThanOrEqual(150);
    expect(res.finishReason).toBe('stop');
  });
});
