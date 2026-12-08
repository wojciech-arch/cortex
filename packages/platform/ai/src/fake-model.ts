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

// Between words: the first line of its case-file and story system text names the task; the replies match its JSON schemas.
const BETWEEN_CASEFILE_MARKER = 'Task: update the hidden case file.';
const BETWEEN_CASEFILE_REPLY = JSON.stringify({
  version: 1,
  events: [{ id: 'e1', name: 'rozmowa o zmywaniu', summary: 'Rozmowa o podziale obowiązków domowych', versions: [{ side: 'a', facts: 'Opisuje, kto i kiedy zmywa naczynia.' }], agreement: 'one-sided' }],
  interpretations: [],
  feelings: [{ side: 'a', eventId: 'e1', feeling: 'zmęczenie' }],
  openAreas: [{ forSide: 'a', area: 'jak wygląda zwykły wieczór w domu' }, { forSide: 'b', area: 'jak wygląda zwykły wieczór w domu' }],
  safetySignals: [],
});
const BETWEEN_STORY_MARKER = 'Task: write the shared story.';
const BETWEEN_STORY_REPLY = JSON.stringify({
  shared: ['Obie osoby chcą, żeby wieczory w domu były spokojniejsze.'],
  differing: [{ topic: 'Zmywanie', a: 'Zmywa codziennie po kolacji.', b: 'Zmywa raz dziennie, wieczorem.' }],
  oneSided: [{ side: 'b', text: 'Brakuje rozmowy o tym, kto co robi.' }],
  feelings: { a: ['zmęczenie'], b: ['żal'] },
});

const answer = (text: string): ModelResponse => ({ text, inputTokens: 1, outputTokens: 1, finishReason: 'stop' });

/** Offline stand-in for the model, used only to render screens; the safety check always reads as safe. */
export function createScriptedCallModel(): CallModel {
  return async (req) => {
    if (req.system === SAFETY_CHECK_SYSTEM) return answer('OK');
    if (req.system.includes(BETWEEN_CASEFILE_MARKER)) return answer(BETWEEN_CASEFILE_REPLY);
    if (req.system.includes(BETWEEN_STORY_MARKER)) return answer(BETWEEN_STORY_REPLY);
    return answer(req.system.includes(ATLAS_INSIGHT_MARKER) ? ATLAS_INSIGHT_REPLY : REPLY);
  };
}
