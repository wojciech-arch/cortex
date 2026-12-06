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
export interface ManifestRow { title: string; body: string }
/** `fallback` is true when some published card or spread is not complete in the UI language, so `contentLanguage` text shows instead. */
export interface HomeData {
  spreads: SpreadView[]; drawableCount: number; openSessionId: string | null; checkins: DueCheckin[]; sessionsLeftToday: number; manifest: ManifestRow[];
  contentLanguage: Locale; fallback: boolean;
}
export interface Message { role: 'user' | 'ai'; body: string; createdAt: string }
/** `messages` and `aiTurns` hold the per-card readings of sessions from before the session dialog: read-only history. */
export interface SessionCard {
  positionIdx: number; card: CardView; insight: string | null; moveAccepted: boolean; rejected: boolean; revealedAt: string | null;
  checkinDueAt: string | null; checkinNote: string | null; checkinAt: string | null; atlasInsight: string | null; messages: Message[]; aiTurns: number;
}
export type DialogMode = 'self' | 'spread' | 'confront' | 'situation';
export interface DialogMessage { mode: DialogMode; role: 'user' | 'ai'; body: string; createdAt: string }
export type AtlasInsightResult = { text: string } | { crisis: true };
export type DialogResult = { kind: 'reply'; text: string; turnsUsed: number } | { kind: 'crisis' };
export interface SessionDetail {
  id: string; status: 'open' | 'closed' | 'crisis'; locale: Locale; contentLocale: Locale; situation: string; createdAt: string; closedAt: string | null; spread: SpreadView;
  cards: SessionCard[]; dialog: DialogMessage[]; dialogTurns: number; dialogTurnsUsed: number;
}
export interface JournalItem { id: string; createdAt: string; status: SessionDetail['status']; situationExcerpt: string; spreadName: string; cards: { name: string; insight: string | null }[] }
export interface CardTexts {
  name: string; subtitle: string; archetype: string | null; essence: string | null; potential: string | null; shadow: string | null;
  question: string; move: string | null; authorNotes: string | null;
}
export type TranslationState = 'complete' | 'partial' | 'missing';
export type Translations = Record<Locale, TranslationState>;
export type CardStatus = 'draft' | 'published' | 'retired';
export interface AdminCard {
  id: string; group: CardGroup; number: number | null; status: CardStatus; imagePath: string | null;
  updatedAt: string; updatedBy: string | null; updatedByName: string | null;
  texts: Partial<Record<Locale, CardTexts>>; translations: Translations;
}
export interface CardSymbol { id: string; path: string }
export interface NewCard { group: 'arcana' | 'axiom'; number: number | null; texts: CardTexts; imageId: string | null }
export interface CardSave { group: CardGroup; number: number | null; texts: Partial<Record<Locale, CardTexts>>; imageId?: string | null }
export interface DeckProgress { arcana: { published: number; target: number }; axioms: { published: number; target: number } }
export type SlotStatus = 'active' | 'archived';
export interface SlotText { idx: number; label: string; meaning: string }
/** `positions` holds every slot stored in the language, archived ones included; a save sends one per active slot. */
export interface SpreadTexts { name: string; purpose: string; positions: SlotText[] }
export interface NewSlot { label: string; meaning: string }
export interface NewSpread { name: string; purpose: string; positions: NewSlot[] }
export interface AdminSpread {
  id: number; slug: string; cardCount: number; status: 'draft' | 'published' | 'archived'; sort: number;
  slots: { idx: number; status: SlotStatus }[];
  updatedAt: string | null; updatedBy: string | null; updatedByName: string | null;
  texts: Partial<Record<Locale, SpreadTexts>>; translations: Translations;
}
export interface Settings { sessionsPerDay: number; dialogTurns: number; checkinDays: number; mainLanguage: Locale }
export type RuleKind = 'principle' | 'manifest';
export interface RuleText { title: string; body: string }
export interface Rule {
  id: string; kind: RuleKind; position: number; status: 'active' | 'archived'; title: string; body: string; updatedAt: string | null; updatedBy: string | null; updatedByName: string | null;
  texts: Partial<Record<Locale, RuleText>>; translations: Translations;
}
export interface RulesData { safeguards: string[]; rules: Rule[]; mainLanguage: Locale }
export interface Stats { sessionsByDay: { day: string; count: number }[]; completionRate: number; checkinsDue: number; checkinsAnswered: number }

export const api = {
  home: (locale: Locale) => apiFetch<HomeData>(`${base}/home?locale=${locale}`),
  manifest: () => apiFetch<{ manifest: ManifestRow[] }>(`${base}/manifest`),
  createSession: (body: { situation: string; spreadSlug: string; locale: Locale }) => apiFetch<{ id: string }>(`${base}/sessions`, { method: 'POST', json: body }),
  session: (id: string) => apiFetch<SessionDetail>(`${base}/sessions/${encodeURIComponent(id)}`),
  revealCard: (id: string, pos: number) => apiFetch<void>(`${base}/sessions/${encodeURIComponent(id)}/cards/${pos}/reveal`, { method: 'POST' }),
  dialog: (id: string, mode: DialogMode, text?: string) => apiFetch<DialogResult>(`${base}/sessions/${encodeURIComponent(id)}/dialog`, { method: 'POST', json: text === undefined ? { mode } : { mode, text } }),
  atlasInsight: (id: string, pos: number) => apiFetch<AtlasInsightResult>(`${base}/sessions/${encodeURIComponent(id)}/cards/${pos}/atlas-insight`, { method: 'POST' }),
  patchCard: (id: string, pos: number, patch: { insight?: string | null; moveAccepted?: boolean; rejected?: boolean }) => apiFetch<void>(`${base}/sessions/${encodeURIComponent(id)}/cards/${pos}`, { method: 'PATCH', json: patch }),
  closeSession: (id: string) => apiFetch<void>(`${base}/sessions/${encodeURIComponent(id)}/close`, { method: 'POST' }),
  deleteSession: (id: string) => apiFetch<void>(`${base}/sessions/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  journal: (locale: Locale) => apiFetch<{ items: JournalItem[] }>(`${base}/journal?locale=${locale}`),
  answerCheckin: (id: string, pos: number, note: string | null) => apiFetch<void>(`${base}/checkins/${encodeURIComponent(id)}/${pos}`, { method: 'POST', json: { note } }),
  exportUrl: `${base}/journal/export`,
  deleteEverything: (phrase: string) => apiFetch<void>('/api/me/delete', { method: 'POST', json: { phrase } }),
  adminCards: () => apiFetch<{ cards: AdminCard[]; progress: DeckProgress; mainLanguage: Locale }>(`${base}/admin/cards`),
  saveCard: (id: string, body: CardSave) => apiFetch<AdminCard>(`${base}/admin/cards/${encodeURIComponent(id)}`, { method: 'PUT', json: body }),
  saveCardText: (id: string, locale: Locale, body: CardTexts) => apiFetch<void>(`${base}/admin/cards/${encodeURIComponent(id)}/texts/${locale}`, { method: 'PUT', json: body }),
  cardSymbols: () => apiFetch<{ symbols: CardSymbol[] }>(`${base}/admin/cards/symbols`),
  createCard: (body: NewCard) => apiFetch<AdminCard>(`${base}/admin/cards`, { method: 'POST', json: body }),
  setCardStatus: (id: string, status: CardStatus) => apiFetch<void>(`${base}/admin/cards/${encodeURIComponent(id)}/status`, { method: 'POST', json: { status } }),
  adminSpreads: () => apiFetch<{ spreads: AdminSpread[]; mainLanguage: Locale }>(`${base}/admin/spreads`),
  saveSpreadTexts: (id: number, locale: Locale, body: SpreadTexts) => apiFetch<void>(`${base}/admin/spreads/${id}/texts/${locale}`, { method: 'PUT', json: body }),
  setSpreadStatus: (id: number, status: AdminSpread['status']) => apiFetch<void>(`${base}/admin/spreads/${id}/status`, { method: 'POST', json: { status } }),
  createSpread: (body: NewSpread) => apiFetch<AdminSpread>(`${base}/admin/spreads`, { method: 'POST', json: body }),
  addSlot: (id: number, body: NewSlot) => apiFetch<AdminSpread>(`${base}/admin/spreads/${id}/slots`, { method: 'POST', json: body }),
  setSlotStatus: (id: number, idx: number, status: SlotStatus) => apiFetch<void>(`${base}/admin/spreads/${id}/slots/${idx}/status`, { method: 'POST', json: { status } }),
  adminRules: () => apiFetch<RulesData>(`${base}/admin/rules`),
  saveRuleText: (id: string, locale: Locale, body: RuleText) => apiFetch<void>(`${base}/admin/rules/${encodeURIComponent(id)}/texts/${locale}`, { method: 'PUT', json: body }),
  createRule: (body: RuleText & { kind: RuleKind }) => apiFetch<Rule>(`${base}/admin/rules`, { method: 'POST', json: body }),
  moveRule: (id: string, direction: 'up' | 'down') => apiFetch<void>(`${base}/admin/rules/${encodeURIComponent(id)}/move`, { method: 'POST', json: { direction } }),
  setRuleStatus: (id: string, status: Rule['status']) => apiFetch<void>(`${base}/admin/rules/${encodeURIComponent(id)}/status`, { method: 'POST', json: { status } }),
  settings: () => apiFetch<Settings>(`${base}/admin/settings`),
  saveSettings: (patch: Partial<Settings>) => apiFetch<Settings>(`${base}/admin/settings`, { method: 'PUT', json: patch }),
  stats: () => apiFetch<Stats>(`${base}/admin/stats`),
};
