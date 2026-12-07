import type { Migration } from '@cortex/platform-db';
import { m0001 } from './0001_schema';

export const migrations: readonly Migration[] = [m0001];
