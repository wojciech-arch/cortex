import type { Locale } from '@cortex/platform-core';
export const SIDES = ['a', 'b'] as const;
export type Side = (typeof SIDES)[number];
export const other = (s: Side): Side => (s === 'a' ? 'b' : 'a');
export type DiscussionState = 'waiting' | 'active' | 'closed';
export type RoundState = 'active' | 'revealing' | 'revealed' | 'blocked';
export type SideStatus = 'invited' | 'joined' | 'talking' | 'done';
export type SafetyKind = 'crisis' | 'violence' | 'threat' | 'control' | 'fear';
export const AI_TURN_CAP = 40;
export const INVITE_DAYS = 7;
export const STORY_MAX_ATTEMPTS = 3;
export const MESSAGE_MAX = 4000;
export const TOPIC_MAX = 200;

export const DISCUSSION_ERROR_CODES = [
  'not-found', 'invalid', 'closed', 'blocked', 'not-active', 'done', 'not-done', 'turn-cap', 'closing-first',
  'invite-invalid', 'invite-used', 'invite-expired', 'invite-own', 'already-in', 'no-next-round', 'nothing-to-retry', 'in-progress',
] as const;
export type DiscussionErrorCode = (typeof DISCUSSION_ERROR_CODES)[number];
export class DiscussionError extends Error {
  constructor(readonly code: DiscussionErrorCode, message: string) { super(message); this.name = 'DiscussionError'; }
}
export interface Participant { userId: string; side: Side; locale: Locale }
