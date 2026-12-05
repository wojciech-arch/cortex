import { generateText } from 'ai';
import type { LanguageModelV3 } from '@ai-sdk/provider';
import { createLanguageModel, type LlmProvider } from './provider';
import type { CallModel } from './types';

// Used when a request sets no timeoutMs. App AI sets one per call so a whole turn stays under Apache's 120 s ProxyTimeout.
export const MODEL_CALL_TIMEOUT_MS = 90_000;

export interface CallModelOptions {
  timeoutMs?: number;
  languageModel?: (provider: LlmProvider, modelId: string) => LanguageModelV3;
}

export function createCallModelWithAiSdk(opts: CallModelOptions = {}): CallModel {
  const timeoutMs = opts.timeoutMs ?? MODEL_CALL_TIMEOUT_MS;
  const languageModel = opts.languageModel ?? createLanguageModel;
  return async (req) => {
    const result = await generateText({
      model: languageModel(req.provider, req.modelId),
      system: req.system,
      messages: req.messages,
      maxOutputTokens: req.maxOutputTokens,
      abortSignal: AbortSignal.timeout(req.timeoutMs ?? timeoutMs),
      maxRetries: 1,
    });
    return {
      text: result.text,
      inputTokens: result.usage.inputTokens ?? 0,
      outputTokens: result.usage.outputTokens ?? 0,
      finishReason: result.finishReason,
    };
  };
}

export const callModelWithAiSdk: CallModel = createCallModelWithAiSdk();
