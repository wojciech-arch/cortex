import { openDb, runMigrations, type Db } from '@cortex/platform-db';
import { migrations } from '../src/server/migrations';

export function freshDb(): Db {
  const db = openDb(':memory:');
  runMigrations(db, migrations);
  return db;
}
