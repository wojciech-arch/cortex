import { describe, expect, it } from 'vitest';
import { suggestTopic } from '../src/server/topic';
import { fakeAi } from './fake-ai';

describe('suggestTopic', () => {
  it('trims and strips quotes, and passes the right call shape', async () => {
    const { ai, calls } = fakeAi(() => ({ kind: 'ok', text: '  "Planning the holidays"\n' }));
    expect(await suggestTopic(ai, { userId: 'A', locale: 'en', topic: 'He ruins every holiday' })).toEqual({ kind: 'ok', suggestion: 'Planning the holidays' });
    expect(calls[0]!.input).toMatchObject({ promptKey: 'topic', maxOutputTokens: 1000, messages: [{ role: 'user', content: 'He ruins every holiday' }] });
    expect(calls[0]!.input.preamble).toContain('neutral investigator');
  });
  it('returns crisis', async () => {
    const { ai } = fakeAi(() => ({ kind: 'crisis' }));
    expect(await suggestTopic(ai, { userId: 'A', locale: 'pl', topic: 'x' })).toEqual({ kind: 'crisis' });
  });
});
