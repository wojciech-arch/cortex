import { SAFETY_CHECK_SYSTEM } from './safety';
import type { CallModel, ModelResponse } from './types';

const REPLY = 'Ta karta zestawia to, co chcesz zachować, z tym, co chcesz zmienić. Co w tym zestawieniu jest dla Ciebie najbardziej znajome?';

const answer = (text: string): ModelResponse => ({ text, inputTokens: 1, outputTokens: 1, finishReason: 'stop' });

/** Offline stand-in for the model, used only to render screens; the safety check always reads as safe. */
export function createScriptedCallModel(): CallModel {
  return async (req) => answer(req.system === SAFETY_CHECK_SYSTEM ? 'OK' : REPLY);
}
