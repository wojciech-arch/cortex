import { z } from 'zod';
import { LOCALES, type Locale } from '@cortex/platform-core';
import { apiFetch } from '@cortex/platform-ui';

const base = '/api/a/between';
export type Side = 'a' | 'b';
export type DiscussionState = 'waiting' | 'active' | 'closed';
export type RoundState = 'active' | 'revealing' | 'revealed' | 'blocked';
export type SideStatus = 'invited' | 'joined' | 'talking' | 'done';

export interface DiscussionSummary {
  id: string; topic: string; side: Side; state: DiscussionState; blocked: boolean; roundN: number; roundState: RoundState;
  mine: SideStatus; theirs: SideStatus; updatedAt: string;
}
export interface TranscriptMessage { id: number; side: Side; role: 'user' | 'assistant'; text: string; createdAt: string; closer: boolean }
export interface RoundView { id: string; n: number; state: RoundState; story: unknown; storyFailed: boolean; messages: TranscriptMessage[] }
export interface DiscussionView {
  id: string; topic: string; side: Side; state: DiscussionState; blocked: boolean; disclosedBySelf: boolean;
  mine: SideStatus; theirs: SideStatus; closingAsked: boolean; rounds: RoundView[]; isCreator: boolean;
  closeness: { percent: number | null; canBringCloser: boolean };
}
export type InterviewResult = { kind: 'question'; message: TranscriptMessage } | { kind: 'crisis' };
export type TopicSuggestion = { suggestion: string } | { crisis: true };
export interface Stats {
  discussions: { waiting: number; active: number; closed: number };
  rounds: { active: number; revealing: number; revealed: number; blocked: number };
  storyFailures: number;
  aiTurnsToday: number;
}

const Line = z.string();
const StorySchema = z.object({
  shared: z.array(Line),
  differing: z.array(z.object({ topic: Line, a: Line, b: Line })),
  oneSided: z.array(z.object({ side: z.enum(['a', 'b']), text: Line })),
  feelings: z.object({ a: z.array(Line), b: z.array(Line) }),
});
export type Story = z.infer<typeof StorySchema>;
const StoriesSchema = z.object({ pl: StorySchema.optional(), en: StorySchema.optional() });

/** The server stores one story per reader language; the reader's own language wins, the other one is the fallback. */
export function storyFor(raw: unknown, locale: Locale): Story | null {
  const parsed = StoriesSchema.safeParse(raw);
  if (!parsed.success) return null;
  const order = [locale, ...LOCALES.filter((l) => l !== locale)];
  for (const l of order) {
    const story = parsed.data[l];
    if (story) return story;
  }
  return null;
}

const d = (id: string) => `${base}/discussions/${encodeURIComponent(id)}`;
const post = <T,>(url: string, json?: unknown) => apiFetch<T>(url, { method: 'POST', ...(json === undefined ? {} : { json }) });

export const api = {
  list: () => apiFetch<{ discussions: DiscussionSummary[] }>(`${base}/discussions`),
  create: (body: { topic: string; locale: Locale }) => post<{ id: string; inviteUrl: string }>(`${base}/discussions`, body),
  view: (id: string) => apiFetch<DiscussionView>(d(id)),
  invite: (id: string) => apiFetch<{ url: string | null }>(`${d(id)}/invite`),
  renewInvite: (id: string) => post<{ url: string }>(`${d(id)}/invite`),
  claim: (body: { token: string; locale: Locale }) => post<{ discussionId: string }>(`${base}/invites/claim`, body),
  send: (id: string, text: string, closer: boolean) => post<InterviewResult>(`${d(id)}/messages`, closer ? { text, closer } : { text }),
  retry: (id: string, closer: boolean) => post<InterviewResult>(`${d(id)}/retry`, closer ? { closer } : undefined),
  closing: (id: string) => post<{ message: TranscriptMessage }>(`${d(id)}/closing`),
  done: (id: string) => post<{ bothDone: boolean }>(`${d(id)}/done`),
  undoDone: (id: string) => apiFetch<void>(`${d(id)}/done`, { method: 'DELETE' }),
  close: (id: string) => post<void>(`${d(id)}/close`),
  nextRound: (id: string) => post<{ n: number }>(`${d(id)}/rounds`),
  suggestTopic: (body: { topic: string; locale: Locale }) => post<TopicSuggestion>(`${base}/topic-suggestion`, body),
  stats: () => apiFetch<Stats>(`${base}/admin/stats`),
};

export const discussionKey = (id: string) => ['between', 'discussion', id] as const;
export const discussionsKey = ['between', 'discussions'] as const;
