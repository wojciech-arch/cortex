import { describe, expect, it } from 'vitest';
import { MockLanguageModelV3 } from 'ai/test';
import type { LanguageModelV3GenerateResult } from '@ai-sdk/provider';
import { createCallModelWithAiSdk, type ModelRequest } from '../src';

const req: ModelRequest = { provider: 'anthropic', modelId: 'm', system: 's', messages: [{ role: 'user', content: 'hi' }], maxOutputTokens: 100 };
const result = (finish: 'stop' | 'length'): LanguageModelV3GenerateResult => ({
  content: [{ type: 'text', text: 'hello' }],
  finishReason: { unified: finish, raw: finish === 'length' ? 'max_tokens' : 'end_turn' },
  usage: { inputTokens: { total: 7, noCache: 7, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 3, text: 3, reasoning: 0 } },
  warnings: [],
});

describe('createCallModelWithAiSdk', () => {
  it('returns text, token counts and the finish reason', async () => {
    const model = new MockLanguageModelV3({ doGenerate: result('length') });
    const callModel = createCallModelWithAiSdk({ languageModel: () => model });
    expect(await callModel(req)).toEqual({ text: 'hello', inputTokens: 7, outputTokens: 3, finishReason: 'length' });
  });
  it('uses the per-request timeout over the default', async () => {
    const model = new MockLanguageModelV3({
      doGenerate: ({ abortSignal }) => new Promise((_resolve, reject) => {
        abortSignal?.addEventListener('abort', () => reject(abortSignal.reason));
      }),
    });
    const callModel = createCallModelWithAiSdk({ timeoutMs: 60_000, languageModel: () => model });
    const started = Date.now();
    await expect(callModel({ ...req, timeoutMs: 20 })).rejects.toThrow();
    expect(Date.now() - started).toBeLessThan(2000);
  });
  it('aborts a call that runs past the timeout', async () => {
    const model = new MockLanguageModelV3({
      doGenerate: ({ abortSignal }) => new Promise((_resolve, reject) => {
        abortSignal?.addEventListener('abort', () => reject(abortSignal.reason));
      }),
    });
    const callModel = createCallModelWithAiSdk({ timeoutMs: 20, languageModel: () => model });
    const started = Date.now();
    await expect(callModel(req)).rejects.toThrow();
    expect(Date.now() - started).toBeLessThan(2000);
    expect(model.doGenerateCalls).toHaveLength(1);
  });
});
