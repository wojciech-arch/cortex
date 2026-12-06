import { describe, expect, it } from 'vitest';
import { callModelWithAiSdk } from '@cortex/platform-ai';
import { pickCallModel } from '../src/pick-call-model';

describe('pickCallModel', () => {
  it('returns the real model by default', () => {
    expect(pickCallModel({ NODE_ENV: 'production' })).toEqual({ callModel: callModelWithAiSdk, fake: false });
  });
  it('returns the scripted model when CORTEX_AI_FAKE=1 outside production', () => {
    const picked = pickCallModel({ CORTEX_AI_FAKE: '1', NODE_ENV: 'development' });
    expect(picked.fake).toBe(true);
    expect(picked.callModel).not.toBe(callModelWithAiSdk);
  });
  it('refuses the fake model in production', () => {
    expect(() => pickCallModel({ CORTEX_AI_FAKE: '1', NODE_ENV: 'production' })).toThrow(
      'CORTEX_AI_FAKE=1 is for local screenshots only. Unset it to start in production.',
    );
  });
  it('ignores CORTEX_AI_FAKE values other than 1', () => {
    expect(pickCallModel({ CORTEX_AI_FAKE: '0', NODE_ENV: 'production' }).fake).toBe(false);
  });
});
