import { createNamespaceHook } from '@cortex/platform-i18n';
import type { AporiaResources } from './locales/pl';

export const useAporiaT = createNamespaceHook<AporiaResources>('aporia');
