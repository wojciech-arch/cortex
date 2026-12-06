import { ApiError } from '@cortex/platform-ui';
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
  'insight-exists': 'errors.insightExists',
  'not-revealed': 'errors.notRevealed',
  'same-mode': 'errors.sameMode',
  'spread-needs-two': 'errors.spreadNeedsTwo',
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
  edge: 'errors.edge',
  'edge-first': 'errors.edgeFirst',
  'main-required': 'errors.mainRequired',
  'main-incomplete': 'errors.mainIncomplete',
  'positions-required': 'errors.positionsRequired',
  'too-many-slots': 'errors.tooManySlots',
  'last-slot': 'errors.lastSlot',
  'number-taken': 'errors.numberTaken',
  'bad-symbol': 'errors.badSymbol',
  'last-card': 'errors.lastCard',
  'last-spread': 'errors.lastSpread',
  'phrase-mismatch': 'errors.phraseMismatch',
  'apps-unavailable': 'errors.appsUnavailable',
  'cleanup-failed': 'errors.cleanupFailed',
};

export function isSignedOut(err: unknown): boolean {
  return err instanceof ApiError && (err.status === 401 || err.code === 'signed-out');
}

export function errorKey(err: unknown): ErrorKey {
  if (err instanceof ApiError && Object.hasOwn(KEY_BY_CODE, err.code)) return KEY_BY_CODE[err.code] ?? 'errors.generic';
  return 'errors.generic';
}

