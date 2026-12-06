import type { Locale } from '@cortex/platform-core';

export type AdminErrorCode =
  | 'invalid' | 'not-found' | 'precondition' | 'main-required' | 'positions-required' | 'too-many-slots' | 'last-slot'
  | 'number-taken' | 'bad-symbol' | 'last-card' | 'last-spread';

export class AdminError extends Error {
  constructor(readonly code: AdminErrorCode, message: string) {
    super(message);
    this.name = 'AdminError';
  }
}

export function mainRequired(missing: readonly string[], locale: Locale): AdminError {
  return new AdminError('main-required', `The main language (${locale}) needs every required field: fill in ${missing.join(', ')}. Only translations may be left blank.`);
}
