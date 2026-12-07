import type { AppAi } from '@cortex/platform-ai';
import type { Locale } from '@cortex/platform-core';
import { NEUTRALITY_PREAMBLE } from './prompts';

export async function suggestTopic(
  ai: AppAi,
  input: { userId: string; locale: Locale; topic: string },
): Promise<{ kind: 'ok'; suggestion: string } | { kind: 'crisis' }> {
  const res = await ai.run('topic', {
    userId: input.userId,
    locale: input.locale,
    system: '',
    messages: [{ role: 'user', content: input.topic }],
    preamble: NEUTRALITY_PREAMBLE,
    promptKey: 'topic',
    maxOutputTokens: 1000,
  });
  if (res.kind === 'crisis') return { kind: 'crisis' };
  return { kind: 'ok', suggestion: res.text.trim().replace(/^["'„“«]+|["'”»“]+$/g, '').trim() };
}
