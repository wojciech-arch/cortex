import type { LlmProvider } from './provider';

export interface AiMessage {
  role: 'user' | 'assistant';
  content: string;
}

export interface ModelRequest {
  provider: LlmProvider;
  modelId: string;
  system: string;
  messages: AiMessage[];
  maxOutputTokens: number;
  timeoutMs?: number;
}

export interface ModelResponse {
  text: string;
  inputTokens: number;
  outputTokens: number;
  finishReason: string;
}

export type CallModel = (req: ModelRequest) => Promise<ModelResponse>;
