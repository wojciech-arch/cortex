import { describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const require = createRequire(join(root, 'packages/platform/db/package.json'));
type Row = { body: string };
interface Db {
  pragma(sql: string): unknown;
  exec(sql: string): void;
  prepare(sql: string): { run(...args: unknown[]): unknown; all(): unknown[] };
  close(): void;
}
const Database = require('better-sqlite3') as new (file: string) => Db;

describe('backup.sh', () => {
  it('takes an online backup that includes writes still in the WAL, readable only by the owner', () => {
    const work = mkdtempSync(join(tmpdir(), 'cortex-backup-'));
    const dataDir = join(work, 'data');
    const backupRoot = join(work, 'backups');
    mkdirSync(join(dataDir, 'apps'), { recursive: true });
    const live = new Database(join(dataDir, 'apps', 'aporia.db'));
    live.pragma('journal_mode = WAL');
    live.pragma('wal_autocheckpoint = 0');
    live.exec('CREATE TABLE t (body TEXT)');
    live.prepare('INSERT INTO t VALUES (?)').run('still in the WAL');
    writeFileSync(join(dataDir, 'notes.txt'), 'not a database');

    execFileSync('bash', [join(root, 'scripts/backup.sh')], { env: { ...process.env, DATA_DIR: dataDir, BACKUP_ROOT: backupRoot }, stdio: 'pipe' });
    live.close();

    const [stamp] = readdirSync(backupRoot);
    const dir = join(backupRoot, stamp!);
    expect(readdirSync(join(dir, 'apps'))).toEqual(['aporia.db.gz']);
    const restored = join(work, 'restored.db');
    writeFileSync(restored, gunzipSync(readFileSync(join(dir, 'apps', 'aporia.db.gz'))));
    const db = new Database(restored);
    expect(db.prepare('SELECT body FROM t').all() as Row[]).toEqual([{ body: 'still in the WAL' }]);
    db.close();
    expect(statSync(join(dir, 'apps', 'aporia.db.gz')).mode & 0o777).toBe(0o600);
    expect(statSync(dir).mode & 0o777).toBe(0o700);
  });
});
