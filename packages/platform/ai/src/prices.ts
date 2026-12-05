import { createLogger } from '@cortex/platform-core';

export interface Price {
  inputPerMTok: number;
  outputPerMTok: number;
}

// Deliberately empty: list prices are not verified in this plan. Unknown models are charged at
// FALLBACK (15/75 USD per million tokens), which overestimates, so budgets trip early, never late.
// Add verified prices here (USD per million tokens, keyed by modelId) to make spend exact.
export const MODEL_PRICES: Readonly<Record<string, Price>> = {};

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
