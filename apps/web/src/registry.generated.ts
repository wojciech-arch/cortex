import type { AppWeb } from '@cortex/platform-ui';

export const webApps: Readonly<Record<string, () => Promise<{ default: AppWeb }>>> = {};
