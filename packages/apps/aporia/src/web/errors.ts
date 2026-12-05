import { ApiError } from '@cortex/platform-ui';
import type { DialogMode } from './api';
import type { AporiaResources } from './locales/pl';

export type ErrorKey = `errors.${keyof AporiaResources['errors']}`;

export const KEY_BY_CODE: Record<string, ErrorKey> = {
  network: 'errors.network',
  'not-found': 'errors.notFound',
  'daily-limit': 'errors.dailyLimit',
  'situation-length': 'errors.situationLength',
  'bad-position': 'errors.badPosition',
  'bad-request': 'errors.badRequest',
  closed: 'errors.closed',
  'turn-limit': 'errors.turnLimit',
  busy: 'errors.busy',
  'not-revealed': 'errors.notRevealed',
  'same-mode': 'errors.sameMode',
  'not-enough-cards': 'errors.notEnoughCards',
  'spread-unavailable': 'errors.spreadUnavailable',
  'ai-budget': 'errors.aiBudget',
  'ai-unavailable': 'errors.aiUnavailable',
  'ai-user-quota': 'errors.aiUserQuota',
  internal: 'errors.internal',
  forbidden: 'errors.forbidden',
  'signed-out': 'errors.signedOut',
  invalid: 'errors.invalid',
  precondition: 'errors.precondition',
  'phrase-mismatch': 'errors.phraseMismatch',
  'apps-unavailable': 'errors.appsUnavailable',
  'cleanup-failed': 'errors.cleanupFailed',
};

export function errorKey(err: unknown): ErrorKey {
  if (err instanceof ApiError && Object.hasOwn(KEY_BY_CODE, err.code)) return KEY_BY_CODE[err.code] ?? 'errors.generic';
  return 'errors.generic';
}

/** The server refuses spread analysis on a one-card spread with a plain bad-request, so the mode tells the two apart. */
export function dialogErrorKey(err: unknown, mode: DialogMode): ErrorKey {
  if (mode === 'spread' && err instanceof ApiError && err.code === 'bad-request') return 'errors.spreadNeedsTwo';
  return errorKey(err);
}
