import type { DiscussionSummary } from './api';

export type ListStatus = 'yourTurn' | 'waitingForThem' | 'revealed' | 'paused' | 'closed' | 'writing';

/** The list summary carries no disclosure flag, so a paused discussion reads the same for both people. */
export function statusOf(s: DiscussionSummary): ListStatus {
  if (s.state === 'closed') return 'closed';
  if (s.blocked || s.roundState === 'blocked') return 'paused';
  if (s.roundState === 'revealed') return 'revealed';
  if (s.roundState === 'revealing') return 'writing';
  return s.mine === 'done' ? 'waitingForThem' : 'yourTurn';
}
