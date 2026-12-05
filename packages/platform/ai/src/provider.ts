import { createAnthropic } from '@ai-sdk/anthropic';
import { createOpenAI } from '@ai-sdk/openai';
import { createGoogleGenerativeAI } from '@ai-sdk/google';
import { createAmazonBedrock } from '@ai-sdk/amazon-bedrock';
import type { LanguageModelV3 } from '@ai-sdk/provider';
import type { TaskTier } from '@cortex/platform-core';
import type { Db } from '@cortex/platform-db';

export const LLM_PROVIDERS = ['anthropic', 'openai', 'bedrock', 'gemini'] as const;
export type LlmProvider = (typeof LLM_PROVIDERS)[number];
type Env = Record<string, string | undefined>;

const DEFAULTS: Record<LlmProvider, { envPrefix: string; models: Record<TaskTier, string> }> = {
  anthropic: { envPrefix: 'ANTHROPIC', models: { reasoning: 'claude-opus-5-5', regular: 'claude-sonnet-5-5', trivial: 'claude-haiku-5-5', vision: 'claude-sonnet-5-5' } },
  openai: { envPrefix: 'OPENAI', models: { reasoning: 'gpt-6-astra', regular: 'gpt-6.1-sol', trivial: 'gpt-6-luna', vision: 'gpt-6.1-sol' } },
  bedrock: { envPrefix: 'BEDROCK', models: { reasoning: 'eu.anthropic.claude-opus-4-8', regular: 'eu.anthropic.claude-sonnet-4-6', trivial: 'eu.anthropic.claude-haiku-4-5-20251001-v1:0', vision: 'eu.anthropic.claude-sonnet-4-6' } },
  gemini: { envPrefix: 'GEMINI', models: { reasoning: 'gemini-3.8-flash', regular: 'gemini-3.8-flash', trivial: 'gemini-3.5-flash-lite', vision: 'gemini-3.8-flash' } },
};

export interface ModelChoice {
  provider: LlmProvider;
  modelId: string;
  source: 'override' | 'env' | 'default';
}

export function isLlmProvider(v: unknown): v is LlmProvider {
  return typeof v === 'string' && (LLM_PROVIDERS as readonly string[]).includes(v);
}

export function resolveModel(db: Db, app: string, task: string, tier: TaskTier, env: Env = process.env): ModelChoice {
  const row = db.prepare('SELECT provider, model FROM ai_model_override WHERE app = ? AND task = ?').get(app, task) as
    | { provider: string; model: string }
    | undefined;
  if (row && isLlmProvider(row.provider)) return { provider: row.provider, modelId: row.model, source: 'override' };

  const provider = env['AI_PROVIDER'] ?? 'anthropic';
  if (!isLlmProvider(provider)) {
    throw new Error(`AI_PROVIDER="${provider}" is not supported. Use one of: ${LLM_PROVIDERS.join(', ')}.`);
  }
  const { envPrefix, models } = DEFAULTS[provider];
  const fromEnv = env[`${envPrefix}_MODEL_${tier.toUpperCase()}`] ?? env[`${envPrefix}_MODEL`];
  if (fromEnv) return { provider, modelId: fromEnv, source: 'env' };
  return { provider, modelId: models[tier], source: 'default' };
}

export function setModelOverride(db: Db, app: string, task: string, provider: LlmProvider, modelId: string): void {
  db.prepare(`INSERT INTO ai_model_override (app, task, provider, model, updated_at) VALUES (?, ?, ?, ?, ?)
    ON CONFLICT (app, task) DO UPDATE SET provider = excluded.provider, model = excluded.model, updated_at = excluded.updated_at`)
    .run(app, task, provider, modelId, new Date().toISOString());
}

export function clearModelOverride(db: Db, app: string, task: string): void {
  db.prepare('DELETE FROM ai_model_override WHERE app = ? AND task = ?').run(app, task);
}

export function createLanguageModel(provider: LlmProvider, modelId: string): LanguageModelV3 {
  switch (provider) {
    case 'anthropic':
      return createAnthropic({ apiKey: process.env['ANTHROPIC_API_KEY'] })(modelId);
    case 'openai':
      return createOpenAI({ apiKey: process.env['OPENAI_API_KEY'] })(modelId);
    case 'gemini':
      return createGoogleGenerativeAI({ apiKey: process.env['GOOGLE_GENERATIVE_AI_API_KEY'] })(modelId);
    case 'bedrock': {
      const bedrock = createAmazonBedrock({ region: process.env['AWS_REGION'] ?? 'eu-central-1' });
      return bedrock(modelId as Parameters<typeof bedrock>[0]);
    }
  }
}
