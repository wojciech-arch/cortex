import { createNamespaceHook } from '@cortex/platform-i18n';
import type { BetweenResources } from './locales/pl';

export const useBetweenT = createNamespaceHook<BetweenResources>('between');
