import { describe, expect, it } from 'vitest';
import { mkdtempSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { openDb, runMigrations, type Db, type Migration } from '../src';

const m = (id: string, sql: string): Migration => ({ id, description: id, up: (db) => db.exec(sql) });

describe('openDb', () => {
  it('creates parent directories and enables WAL + foreign keys', () => {
    const dir = mkdtempSync(join(tmpdir(), 'cortex-db-'));
    const db = openDb(join(dir, 'nested', 'x.db'));
    expect(db.pragma('journal_mode', { simple: true })).toBe('wal');
    expect(db.pragma('foreign_keys', { simple: true })).toBe(1);
  });
  it('turns on secure_delete so deleted text is overwritten, not left in free pages', () => {
    const dir = mkdtempSync(join(tmpdir(), 'cortex-db-'));
    const file = join(dir, 'x.db');
    const db = openDb(file);
    expect(db.pragma('secure_delete', { simple: true })).toBe(1);
    db.exec('CREATE TABLE t (body TEXT)');
    db.prepare('INSERT INTO t VALUES (?)').run(`SEKRET-${'x'.repeat(500)}`);
    db.exec('DELETE FROM t');
    db.pragma('wal_checkpoint(TRUNCATE)');
    db.close();
    expect(readFileSync(file).includes('SEKRET-')).toBe(false);
  });
});

describe('runMigrations', () => {
  it('applies in id order and only once', () => {
    const db = openDb(':memory:');
    const list = [m('0002', 'ALTER TABLE a ADD COLUMN b TEXT'), m('0001', 'CREATE TABLE a (id INTEGER)')];
    expect(runMigrations(db, list)).toEqual(['0001', '0002']);
    expect(runMigrations(db, list)).toEqual([]);
  });
  it('rolls back a failing migration and names it', () => {
    const db = openDb(':memory:');
    const bad: Migration = { id: '0001', description: 'bad', up: (d) => { d.exec('CREATE TABLE t (id INTEGER)'); throw new Error('boom'); } };
    expect(() => runMigrations(db, [bad])).toThrow(/0001.*boom/);
    expect(db.prepare("SELECT count(*) FROM sqlite_master WHERE name = 't'").pluck().get()).toBe(0);
  });
  it('rejects duplicate and malformed ids', () => {
    const db = openDb(':memory:');
    expect(() => runMigrations(db, [m('0001', 'SELECT 1'), m('0001', 'SELECT 1')])).toThrow(/Duplicate/);
    expect(() => runMigrations(db, [m('1', 'SELECT 1')])).toThrow(/NNNN/);
  });
  it('accepts prefixed platform ids', () => {
    const db = openDb(':memory:');
    expect(runMigrations(db, [m('ai-0001', 'SELECT 1')])).toEqual(['ai-0001']);
  });
  it('skips a migration another connection applied after the applied set was read', () => {
    const file = join(mkdtempSync(join(tmpdir(), 'cortex-db-')), 'race.db');
    const a = openDb(file);
    const b = openDb(file);
    let upCalls = 0;
    const mig: Migration = { id: '0001', description: 'once', up: (d) => { upCalls++; d.exec('CREATE TABLE r (id INTEGER)'); } };
    let raced = false;
    const realTransaction = a.transaction.bind(a) as (fn: () => void) => ReturnType<Db['transaction']>;
    Object.defineProperty(a, 'transaction', {
      value: (fn: () => void) => {
        if (!raced) {
          raced = true;
          expect(runMigrations(b, [mig])).toEqual(['0001']);
        }
        return realTransaction(fn);
      },
    });
    const list = [mig];
    expect(runMigrations(a, list)).toEqual([]);
    expect(upCalls).toBe(1);
  });
});
