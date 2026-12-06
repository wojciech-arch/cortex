import { SAFETY_CHECK_SYSTEM } from './safety';
import type { CallModel, ModelResponse } from './types';

const REPLY = 'Ta karta zestawia to, co chcesz zachować, z tym, co chcesz zmienić. Co w tym zestawieniu jest dla Ciebie najbardziej znajome?';

const ATLAS_INSIGHT_MARKER = 'Tryb: Wgląd Atlasu';
const ATLAS_INSIGHT_REPLY = [
  'Ta karta w tej pozycji może wskazywać na napięcie między tym, co znane, a tym, czego się obawiasz. To tylko hipoteza, którą możesz sprawdzić.',
  '- Zwróć uwagę, co w opisanej sytuacji powtarza się od dawna.',
  '- Sprawdź, czy karta pokazuje wybór, czy raczej jego odkładanie.',
  '- Zobacz, które słowo z karty najmniej do Ciebie pasuje.',
  'Co w tej sytuacji chronisz, nie podejmując decyzji? Jak wyglądałby ten sam wybór bez presji czasu?',
].join('\n');

const answer = (text: string): ModelResponse => ({ text, inputTokens: 1, outputTokens: 1, finishReason: 'stop' });

/** Offline stand-in for the model, used only to render screens; the safety check always reads as safe. */
export function createScriptedCallModel(): CallModel {
  return async (req) => {
    if (req.system === SAFETY_CHECK_SYSTEM) return answer('OK');
    return answer(req.system.includes(ATLAS_INSIGHT_MARKER) ? ATLAS_INSIGHT_REPLY : REPLY);
  };
}
