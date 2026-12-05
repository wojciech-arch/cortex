import { createLogger } from '@cortex/platform-core';

export interface Price {
  inputPerMTok: number;
  outputPerMTok: number;
}

// Anthropic first-party list prices (USD per million tokens); Bedrock ids and other models fall back to FALLBACK.
export const MODEL_PRICES: Readonly<Record<string, Price>> = {
  'claude-opus-5-5': { inputPerMTok: 4, outputPerMTok: 20 },
  'claude-sonnet-5-5': { inputPerMTok: 2, outputPerMTok: 10 },
  'claude-haiku-5-5': { inputPerMTok: 0.1, outputPerMTok: 0.5 },
};

const FALLBACK: Price = { inputPerMTok: 15, outputPerMTok: 75 };
const log = createLogger('ai:prices');
const warnedUnpriced = new Set<string>();

export function estimateCostUsd(
  modelId: string,
  inputTokens: number,
  outputTokens: number,
  prices: Readonly<Record<string, Price>> = MODEL_PRICES,
): number {
  const p = prices[modelId] ?? FALLBACK;
  if (p === FALLBACK && !warnedUnpriced.has(modelId)) {
    warnedUnpriced.add(modelId);
    log.warn('no price for model; charging the conservative fallback. Add it to MODEL_PRICES in packages/platform/ai/src/prices.ts', { modelId, fallback: FALLBACK });
  }
  return (inputTokens * p.inputPerMTok + outputTokens * p.outputPerMTok) / 1_000_000;
}
