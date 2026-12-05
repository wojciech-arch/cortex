import type { BetterAuthPlugin } from 'better-auth';
import type { Locale } from '@cortex/platform-core';
import type { Db } from '@cortex/platform-db';

export interface PhraseAccessOptions {
  db: Db;
  pepper: string;
  wordlists: Record<Locale, readonly string[]>;
  addMember: (userId: string, organizationId: string) => Promise<void>;
}

export const phraseAccess = (_opts: PhraseAccessOptions) => ({ id: 'phrase-access', endpoints: {} }) satisfies BetterAuthPlugin;
