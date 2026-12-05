import { generateText } from 'ai';
import { createLanguageModel } from './provider';
import type { CallModel } from './types';

export const callModelWithAiSdk: CallModel = async (req) => {
  const result = await generateText({
    model: createLanguageModel(req.provider, req.modelId),
    system: req.system,
    messages: req.messages,
    maxOutputTokens: req.maxOutputTokens,
  });
  return {
    text: result.text,
    inputTokens: result.usage.inputTokens ?? 0,
    outputTokens: result.usage.outputTokens ?? 0,
    finishReason: result.finishReason,
  };
};
