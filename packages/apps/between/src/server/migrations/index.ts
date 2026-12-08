import type { Migration } from '@cortex/platform-db';
import { m0001 } from './0001_schema';
import { m0002 } from './0002_closer';

export const migrations: readonly Migration[] = [m0001, m0002];
