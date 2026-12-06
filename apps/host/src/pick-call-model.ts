import { callModelWithAiSdk, createScriptedCallModel, type CallModel } from '@cortex/platform-ai';

export interface PickedCallModel { callModel: CallModel; fake: boolean }

export function pickCallModel(env: Record<string, string | undefined>): PickedCallModel {
  if (env['CORTEX_AI_FAKE'] !== '1') return { callModel: callModelWithAiSdk, fake: false };
  if (env['NODE_ENV'] === 'production') {
    throw new Error('CORTEX_AI_FAKE=1 is for local screenshots only. Unset it to start in production.');
  }
  return { callModel: createScriptedCallModel(), fake: true };
}
