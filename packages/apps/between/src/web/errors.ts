import { ApiError } from '@cortex/platform-ui';
import type { BetweenResources } from './locales/pl';

export type ErrorKey = `errors.${keyof BetweenResources['errors']}`;

/** Server messages are English only, so every code a route can answer with has its own localized text. */
const KEY_BY_CODE: Record<string, ErrorKey> = {
  network: 'errors.network',
  'signed-out': 'errors.signedOut',
  forbidden: 'errors.forbidden',
  internal: 'errors.internal',
  'not-found': 'errors.notFound',
  invalid: 'errors.invalid',
  closed: 'errors.closed',
  blocked: 'errors.blocked',
  'not-active': 'errors.notActive',
  done: 'errors.done',
  'not-done': 'errors.notDone',
  'turn-cap': 'errors.turnCap',
  'closing-first': 'errors.closingFirst',
  'invite-invalid': 'errors.inviteInvalid',
  'invite-used': 'errors.inviteUsed',
  'invite-expired': 'errors.inviteExpired',
  'invite-own': 'errors.inviteOwn',
  'already-in': 'errors.alreadyIn',
  'no-next-round': 'errors.noNextRound',
  'nothing-to-retry': 'errors.nothingToRetry',
  'in-progress': 'errors.inProgress',
  'ai-budget': 'errors.aiBudget',
  'ai-user-quota': 'errors.aiUserQuota',
  'ai-unavailable': 'errors.aiUnavailable',
};

export function errorKey(err: unknown): ErrorKey {
  return err instanceof ApiError && Object.hasOwn(KEY_BY_CODE, err.code) ? KEY_BY_CODE[err.code] ?? 'errors.generic' : 'errors.generic';
}
