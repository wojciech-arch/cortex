import type { Logger } from '@cortex/platform-core';
import { openDb, runMigrations, type Db } from '@cortex/platform-db';
import { migrations } from '../src/server/migrations';

export function freshDb(): Db { const db = openDb(':memory:'); runMigrations(db, migrations); return db; }

export interface LogLine { level: 'info' | 'warn' | 'error'; msg: string; fields?: Record<string, unknown> }
export function memoryLog(): { log: Logger; lines: LogLine[] } {
  const lines: LogLine[] = [];
  const at = (level: LogLine['level']) => (msg: string, fields?: Record<string, unknown>) => { lines.push({ level, msg, fields }); };
  return { log: { info: at('info'), warn: at('warn'), error: at('error') }, lines };
}
