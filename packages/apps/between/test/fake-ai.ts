import type { AiRunInput, AiRunResult, AppAi } from '@cortex/platform-ai';

export interface Call { task: string; input: AiRunInput }

export function fakeAi(reply: (task: string, input: AiRunInput, n: number) => AiRunResult | Error) {
  const calls: Call[] = [];
  const ai: AppAi = {
    run: async (task, input) => {
      calls.push({ task, input });
      const r = reply(task, input, calls.filter((c) => c.task === task).length);
      if (r instanceof Error) throw r;
      return r;
    },
  };
  return { ai, calls };
}
