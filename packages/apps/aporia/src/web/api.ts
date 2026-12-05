import type { Locale } from '@cortex/platform-core';
import { apiFetch } from '@cortex/platform-ui';

const base = '/api/a/aporia';
export type CardGroup = 'arcana' | 'axiom' | 'major' | 'water' | 'air' | 'fire' | 'earth';
export interface CardView {
  id: string; group: CardGroup; number: number | null; name: string; subtitle: string;
  essence: string | null; potential: string | null; shadow: string | null; question: string; move: string | null; imagePath: string | null;
}
export interface SpreadView { id: number; slug: string; cardCount: number; name: string; purpose: string; positions: { idx: number; label: string; meaning: string }[] }
export interface DueCheckin { sessionId: string; positionIdx: number; cardName: string; move: string; dueAt: string }
export interface HomeData { spreads: SpreadView[]; drawableCount: number; openSessionId: string | null; checkins: DueCheckin[]; sessionsLeftToday: number }
export interface Message { role: 'user' | 'ai'; body: string; createdAt: string }
export interface SessionCard { positionIdx: number; card: CardView; insight: string | null; moveAccepted: boolean; checkinDueAt: string | null; checkinNote: string | null; checkinAt: string | null; messages: Message[]; aiTurns: number }
export interface SessionDetail { id: string; status: 'open' | 'closed' | 'crisis'; locale: Locale; situation: string; createdAt: string; closedAt: string | null; spread: SpreadView; turnsPerCard: number; cards: SessionCard[] }
export type ReadingResult = { kind: 'reply'; text: string; aiTurns: number } | { kind: 'crisis' };
export interface JournalItem { id: string; createdAt: string; status: SessionDetail['status']; situationExcerpt: string; spreadName: string; cards: { name: string; insight: string | null }[] }
export interface CardTexts {
  name: string; subtitle: string; archetype: string | null; essence: string | null; potential: string | null; shadow: string | null;
  question: string; move: string | null; authorNotes: string | null;
}
export interface AdminCard { id: string; group: CardGroup; number: number | null; status: 'draft' | 'published' | 'retired'; texts: Partial<Record<Locale, CardTexts>> }
export interface DeckProgress { arcana: { published: number; target: number }; axioms: { published: number; target: number } }
export interface SpreadTexts { name: string; purpose: string; positions: { label: string; meaning: string }[] }
export interface AdminSpread { id: number; slug: string; cardCount: number; status: 'draft' | 'published'; sort: number; texts: Partial<Record<Locale, SpreadTexts>> }
export interface Settings { sessionsPerDay: number; turnsPerCard: number; checkinDays: number }
export interface Stats { sessionsByDay: { day: string; count: number }[]; completionRate: number; checkinsDue: number; checkinsAnswered: number }

export const api = {
  home: (locale: Locale) => apiFetch<HomeData>(`${base}/home?locale=${locale}`),
  createSession: (body: { situation: string; spreadSlug: string; locale: Locale }) => apiFetch<{ id: string }>(`${base}/sessions`, { method: 'POST', json: body }),
  session: (id: string) => apiFetch<SessionDetail>(`${base}/sessions/${encodeURIComponent(id)}`),
  openCard: (id: string, pos: number) => apiFetch<ReadingResult>(`${base}/sessions/${encodeURIComponent(id)}/cards/${pos}/open`, { method: 'POST' }),
  sendMessage: (id: string, pos: number, text: string) => apiFetch<ReadingResult>(`${base}/sessions/${encodeURIComponent(id)}/cards/${pos}/messages`, { method: 'POST', json: { text } }),
  patchCard: (id: string, pos: number, patch: { insight?: string | null; moveAccepted?: boolean }) => apiFetch<void>(`${base}/sessions/${encodeURIComponent(id)}/cards/${pos}`, { method: 'PATCH', json: patch }),
  closeSession: (id: string) => apiFetch<void>(`${base}/sessions/${encodeURIComponent(id)}/close`, { method: 'POST' }),
  deleteSession: (id: string) => apiFetch<void>(`${base}/sessions/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  journal: (locale: Locale) => apiFetch<{ items: JournalItem[] }>(`${base}/journal?locale=${locale}`),
  answerCheckin: (id: string, pos: number, note: string | null) => apiFetch<void>(`${base}/checkins/${encodeURIComponent(id)}/${pos}`, { method: 'POST', json: { note } }),
  exportUrl: `${base}/journal/export`,
  deleteEverything: (phrase: string) => apiFetch<void>('/api/me/delete', { method: 'POST', json: { phrase } }),
  adminCards: () => apiFetch<{ cards: AdminCard[]; progress: DeckProgress }>(`${base}/admin/cards`),
  saveCard: (id: string, body: Omit<AdminCard, 'id' | 'status'>) => apiFetch<AdminCard>(`${base}/admin/cards/${encodeURIComponent(id)}`, { method: 'PUT', json: body }),
  setCardStatus: (id: string, status: 'draft' | 'published') => apiFetch<void>(`${base}/admin/cards/${encodeURIComponent(id)}/status`, { method: 'POST', json: { status } }),
  adminSpreads: () => apiFetch<{ spreads: AdminSpread[] }>(`${base}/admin/spreads`),
  saveSpreadTexts: (id: number, locale: Locale, body: SpreadTexts) => apiFetch<void>(`${base}/admin/spreads/${id}/texts/${locale}`, { method: 'PUT', json: body }),
  setSpreadStatus: (id: number, status: AdminSpread['status']) => apiFetch<void>(`${base}/admin/spreads/${id}/status`, { method: 'POST', json: { status } }),
  settings: () => apiFetch<Settings>(`${base}/admin/settings`),
  saveSettings: (patch: Partial<Settings>) => apiFetch<Settings>(`${base}/admin/settings`, { method: 'PUT', json: patch }),
  stats: () => apiFetch<Stats>(`${base}/admin/stats`),
};
