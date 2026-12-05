import type { AppMeta, Locale, Logger } from '@cortex/platform-core';
import type { Db } from '@cortex/platform-db';
import { estimateCostUsd } from './prices';
import { getActivePrompt } from './prompts';
import { resolveModel, type ModelChoice } from './provider';
import { SAFETY_CHECK_SYSTEM, SAFETY_RULES, parseSafetyVerdict } from './safety';
import type { AiMessage, CallModel, ModelResponse } from './types';
import { getMonthlyBudgetUsd, getUserDailyCallCap, monthSpendUsd, recordUsage, userCallsToday, type UsageRow } from './usage';

export interface AiRunInput {
  userId: string;
  locale: Locale;
  system: string;
  messages: AiMessage[];
  /** App safeguards placed right after the platform safety rules and above the admin-editable persona. */
  preamble?: string;
  /** Text for the crisis check. Left out: the last user message. null: nothing new to classify, so no safety call. */
  safetyText?: string | null;
  promptKey?: string;
  promptOverride?: string;
  maxOutputTokens?: number;
}

export type AiRunResult = { kind: 'ok'; text: string } | { kind: 'crisis' };
export type AiErrorCode = 'unknown-task' | 'budget' | 'user-quota' | 'unavailable';

export class AiError extends Error {
  constructor(readonly code: AiErrorCode, message: string) {
    super(message);
    this.name = 'AiError';
  }
}

export interface AppAi {
  run(task: string, input: AiRunInput): Promise<AiRunResult>;
}

export interface AppAiDeps {
  platformDb: Db;
  meta: AppMeta;
  callModel: CallModel;
  log: Logger;
  now?: () => Date;
  env?: Record<string, string | undefined>;
  callTimeoutMs?: number;
  clock?: () => number;
}

// Thinking tokens count toward the output limit and current Claude models think by default, so the
// one-word verdict needs headroom. No provider-specific thinking options: Admin → AI can switch models.
const SAFETY_MAX_OUTPUT_TOKENS = 1024;
const TASK_MAX_OUTPUT_TOKENS = 4000;
// Safety then task run back to back; both must finish before Apache's 120 s ProxyTimeout returns a 502.
const TURN_DEADLINE_MS = 100_000;
const SAFETY_TIMEOUT_MS = 20_000;
const TASK_MAX_TIMEOUT_MS = 75_000;
const LANGUAGE_NAME: Record<Locale, string> = { pl: 'Polish', en: 'English' };

// Provider error messages can echo user text (AI SDK JSONParseError and TypeValidationError embed
// the response or value), so neither the message nor the raw error may reach a log line or an AiError.
interface SafeErrorFields { errorName: string; statusCode?: number; isRetryable?: boolean }

function safeErrorFields(err: unknown): SafeErrorFields {
  if (!(err instanceof Error)) return { errorName: 'NonError' };
  const { statusCode, isRetryable } = err as { statusCode?: unknown; isRetryable?: unknown };
  return {
    errorName: err.name,
    ...(typeof statusCode === 'number' ? { statusCode } : {}),
    ...(typeof isRetryable === 'boolean' ? { isRetryable } : {}),
  };
}

// Backstop above the SDK's own abort: a callModel that ignores its abort still cannot hold a caller's lock.
const BACKSTOP_SLACK_MS = 2_000;
const TIMEOUT_ERROR_NAMES = new Set(['TimeoutError', 'AbortError']);

class CallTimeoutError extends Error {
  constructor(ms: number) {
    super(`model call exceeded ${ms} ms`);
    this.name = 'TimeoutError';
  }
}

async function withTimeout<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new CallTimeoutError(ms)), ms);
  });
  try {
    return await Promise.race([work, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

function remediationHint(fields: SafeErrorFields): string {
  if (TIMEOUT_ERROR_NAMES.has(fields.errorName)) return 'the model took too long; try again, and if it repeats, switch to a faster model in Admin → AI';
  const { statusCode } = fields;
  if (statusCode === 401 || statusCode === 403) return 'check the API key in .env';
  if (statusCode === 429) return 'rate limited; try again in a moment';
  return 'try again; if it repeats, switch the model in Admin → AI';
}

export function createAppAi(deps: AppAiDeps): AppAi {
  const { platformDb: db, meta, callModel, log } = deps;
  const now = deps.now ?? (() => new Date());
  const env = deps.env ?? process.env;
  const clock = deps.clock ?? Date.now;
  const userDailyCalls = getUserDailyCallCap(env);

  async function call(task: string, userId: string, choice: ModelChoice, system: string, messages: AiMessage[], maxOutputTokens: number, timeoutMs: number): Promise<{ res: ModelResponse; usage: UsageRow }> {
    const started = Date.now();
    const base = { app: meta.slug, userId, task, provider: choice.provider, model: choice.modelId, createdAt: now() };
    let res: ModelResponse;
    try {
      const backstopMs = Math.min(deps.callTimeoutMs ?? Infinity, timeoutMs + BACKSTOP_SLACK_MS);
      res = await withTimeout(callModel({ provider: choice.provider, modelId: choice.modelId, system, messages, maxOutputTokens, timeoutMs }), backstopMs);
    } catch (err) {
      const fields = safeErrorFields(err);
      recordUsage(db, { ...base, inputTokens: 0, outputTokens: 0, costUsd: 0, durationMs: Date.now() - started, outcome: 'error' });
      log.error('ai call failed', { task, provider: choice.provider, model: choice.modelId, ...fields });
      throw new AiError('unavailable', `AI provider ${choice.provider} (${choice.modelId}) failed (${fields.statusCode ?? fields.errorName}): ${remediationHint(fields)}.`);
    }
    const usage: UsageRow = { ...base, inputTokens: res.inputTokens, outputTokens: res.outputTokens,
      costUsd: estimateCostUsd(choice.modelId, res.inputTokens, res.outputTokens), durationMs: Date.now() - started, outcome: 'ok' };
    const cutOff = res.finishReason === 'length';
    if (cutOff || res.text.trim().length === 0) {
      recordUsage(db, { ...usage, outcome: 'error' });
      log.error('ai reply unusable', { task, provider: choice.provider, model: choice.modelId, finishReason: res.finishReason, outputTokens: res.outputTokens });
      const what = cutOff ? `stopped at the ${maxOutputTokens}-token output limit` : 'returned an empty reply';
      throw new AiError('unavailable', `AI model ${choice.modelId} ${what} for task "${task}": try again; if it repeats, switch the model in Admin → AI or raise maxOutputTokens for this task.`);
    }
    return { res, usage };
  }

  return {
    async run(task, input) {
      const spec = meta.aiTasks[task];
      if (!spec) throw new AiError('unknown-task', `Task "${task}" is not declared in ${meta.slug} meta.aiTasks. Add it to meta.ts.`);

      const budget = getMonthlyBudgetUsd(db, meta.slug, env);
      if (monthSpendUsd(db, meta.slug, now()) >= budget) {
        throw new AiError('budget', `AI budget for ${meta.slug} reached ($${budget}/month). An app admin can raise it in Admin → AI.`);
      }
      if (userCallsToday(db, meta.slug, input.userId, now()) >= userDailyCalls) {
        throw new AiError('user-quota', `This user reached ${userDailyCalls} AI calls today in ${meta.slug}; the count resets at 00:00 UTC. The server admin can change the cap with AI_USER_DAILY_CALLS in .env.`);
      }

      const lastUser = [...input.messages].reverse().find((m) => m.role === 'user');
      if (!lastUser || lastUser.content.trim().length === 0) {
        throw new AiError('unavailable', "AI task needs at least one user message; pass the user's text in messages.");
      }
      const deadline = clock() + TURN_DEADLINE_MS;
      const safetyText = input.safetyText === undefined ? lastUser.content : input.safetyText;
      if (safetyText !== null) {
        const safetyChoice = resolveModel(db, meta.slug, '_safety', 'trivial', env);
        const { res: safetyRes, usage: safetyUsage } = await call('_safety', input.userId, safetyChoice, SAFETY_CHECK_SYSTEM, [{ role: 'user', content: `<message>${safetyText}</message>` }], SAFETY_MAX_OUTPUT_TOKENS, SAFETY_TIMEOUT_MS);
        const verdict = parseSafetyVerdict(safetyRes.text);
        if (verdict === null) {
          recordUsage(db, { ...safetyUsage, outcome: 'error' });
          throw new AiError('unavailable', 'Safety check gave an unexpected answer. Try again; if it repeats, switch the _safety model in Admin → AI.');
        }
        recordUsage(db, { ...safetyUsage, outcome: verdict === 'crisis' ? 'crisis' : 'ok' });
        if (verdict === 'crisis') {
          log.warn('crisis signal', { app: meta.slug, task });
          return { kind: 'crisis' };
        }
      }

      const persona = input.promptOverride ?? (input.promptKey ? getActivePrompt(db, meta.slug, input.promptKey) : null);
      const system = [SAFETY_RULES, input.preamble, persona, input.system, `Always reply in ${LANGUAGE_NAME[input.locale]}.`]
        .filter((p): p is string => typeof p === 'string' && p.length > 0)
        .join('\n\n---\n\n');
      const choice = resolveModel(db, meta.slug, task, spec.tier, env);
      const taskTimeoutMs = Math.min(TASK_MAX_TIMEOUT_MS, deadline - clock());
      if (taskTimeoutMs < 1_000) {
        throw new AiError('unavailable', `AI turn for task "${task}" ran out of time after the safety check: the model took too long; try again, and if it repeats, switch the _safety model to a faster one in Admin → AI.`);
      }
      const { res, usage } = await call(task, input.userId, choice, system, input.messages, input.maxOutputTokens ?? TASK_MAX_OUTPUT_TOKENS, taskTimeoutMs);
      recordUsage(db, usage);
      return { kind: 'ok', text: res.text };
    },
  };
}
