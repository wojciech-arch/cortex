import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { openDb, runMigrations, type Db } from '@cortex/platform-db';
import { activatePromptVersion, aiMigrations, createPromptVersion, ensureDefaultPrompts, getActivePrompt, listPromptVersions } from '../src';

const fresh = () => { const db = openDb(':memory:'); runMigrations(db, aiMigrations); return db; };

describe('prompt versions', () => {
  it('seeds a default once as active version 1', () => {
    const db = fresh();
    ensureDefaultPrompts(db, 'aporia', { persona: 'v1 text' });
    ensureDefaultPrompts(db, 'aporia', { persona: 'v1 text' });
    expect(getActivePrompt(db, 'aporia', 'persona')).toBe('v1 text');
    expect(listPromptVersions(db, 'aporia', 'persona')).toEqual([expect.objectContaining({ version: 1, createdBy: 'system', active: true })]);
  });
  describe('system default upgrades, admin version kept', () => {
    it('replaces an active system version whose body differs from the new default', () => {
      const db = fresh();
      ensureDefaultPrompts(db, 'aporia', { persona: 'old default' });
      ensureDefaultPrompts(db, 'aporia', { persona: 'new default' });
      expect(getActivePrompt(db, 'aporia', 'persona')).toBe('new default');
      expect(listPromptVersions(db, 'aporia', 'persona').map((v) => [v.version, v.body, v.createdBy, v.active])).toEqual([
        [2, 'new default', 'system', true],
        [1, 'old default', 'system', false],
      ]);
      ensureDefaultPrompts(db, 'aporia', { persona: 'new default' });
      expect(listPromptVersions(db, 'aporia', 'persona')).toHaveLength(2);
    });
    it('leaves an active admin version alone and adds no version', () => {
      const db = fresh();
      ensureDefaultPrompts(db, 'aporia', { persona: 'old default' });
      createPromptVersion(db, 'aporia', 'persona', 'admin text', 'admin-1');
      activatePromptVersion(db, 'aporia', 'persona', 2);
      ensureDefaultPrompts(db, 'aporia', { persona: 'new default' });
      expect(getActivePrompt(db, 'aporia', 'persona')).toBe('admin text');
      expect(listPromptVersions(db, 'aporia', 'persona').map((v) => [v.version, v.createdBy, v.active])).toEqual([
        [2, 'admin-1', true],
        [1, 'system', false],
      ]);
    });
    it('upgrades past an admin draft when the system version is the active one', () => {
      const db = fresh();
      ensureDefaultPrompts(db, 'aporia', { persona: 'old default' });
      createPromptVersion(db, 'aporia', 'persona', 'admin draft', 'admin-1');
      ensureDefaultPrompts(db, 'aporia', { persona: 'new default' });
      expect(listPromptVersions(db, 'aporia', 'persona').map((v) => [v.version, v.body, v.active])).toEqual([
        [3, 'new default', true],
        [2, 'admin draft', false],
        [1, 'old default', false],
      ]);
    });
    it('switches an admin-reactivated system version back to the default, but never an admin-created one', () => {
      const db = fresh();
      ensureDefaultPrompts(db, 'aporia', { persona: 'old default' });
      ensureDefaultPrompts(db, 'aporia', { persona: 'new default' });
      activatePromptVersion(db, 'aporia', 'persona', 1);
      ensureDefaultPrompts(db, 'aporia', { persona: 'new default' });
      expect(listPromptVersions(db, 'aporia', 'persona').map((v) => [v.version, v.body, v.createdBy, v.active])).toEqual([
        [3, 'new default', 'system', true],
        [2, 'new default', 'system', false],
        [1, 'old default', 'system', false],
      ]);
      createPromptVersion(db, 'aporia', 'persona', 'old default', 'admin-1');
      activatePromptVersion(db, 'aporia', 'persona', 4);
      ensureDefaultPrompts(db, 'aporia', { persona: 'new default' });
      expect(getActivePrompt(db, 'aporia', 'persona')).toBe('old default');
      expect(listPromptVersions(db, 'aporia', 'persona')).toHaveLength(4);
    });
    it('keeps each key separate', () => {
      const db = fresh();
      ensureDefaultPrompts(db, 'aporia', { persona: 'p1', other: 'o1' });
      createPromptVersion(db, 'aporia', 'other', 'admin other', 'admin-1');
      activatePromptVersion(db, 'aporia', 'other', 2);
      ensureDefaultPrompts(db, 'aporia', { persona: 'p2', other: 'o2' });
      expect(getActivePrompt(db, 'aporia', 'persona')).toBe('p2');
      expect(getActivePrompt(db, 'aporia', 'other')).toBe('admin other');
    });
  });
  it('creates inactive drafts and activates exactly one', () => {
    const db = fresh();
    ensureDefaultPrompts(db, 'aporia', { persona: 'v1' });
    const v2 = createPromptVersion(db, 'aporia', 'persona', 'v2', 'admin-1');
    expect(v2).toMatchObject({ version: 2, active: false });
    activatePromptVersion(db, 'aporia', 'persona', 2);
    expect(getActivePrompt(db, 'aporia', 'persona')).toBe('v2');
    expect(listPromptVersions(db, 'aporia', 'persona').filter((v) => v.active)).toHaveLength(1);
  });
  it('refuses to activate a missing version', () => {
    const db = fresh();
    expect(() => activatePromptVersion(db, 'aporia', 'persona', 9)).toThrow(/version 9/);
  });
});

// Two instances booting on one WAL file: B reads, then A tries to upgrade before B writes. A deferred
// transaction lets A commit and B then fails with SQLITE_BUSY_SNAPSHOT; an immediate one makes A wait.
describe('ensureDefaultPrompts across two connections', () => {
  it('lets both instances boot and creates exactly one upgraded version', () => {
    const dir = mkdtempSync(join(tmpdir(), 'cortex-prompts-'));
    const file = join(dir, 'platform.db');
    const a = openDb(file);
    const b = openDb(file);
    try {
      runMigrations(a, aiMigrations);
      ensureDefaultPrompts(a, 'aporia', { persona: 'old default' });
      a.pragma('busy_timeout = 0');
      let aDeferred = false;
      let hooked = false;
      const runA = () => ensureDefaultPrompts(a, 'aporia', { persona: 'new default' });
      const bInterleaved = new Proxy(b, {
        get(target, prop) {
          if (prop !== 'prepare') {
            const v: unknown = Reflect.get(target, prop, target);
            return typeof v === 'function' ? v.bind(target) : v;
          }
          return (sql: string) => {
            const stmt = target.prepare(sql);
            const realGet = stmt.get.bind(stmt);
            return Object.assign(stmt, {
              get: (...args: Parameters<typeof realGet>) => {
                const row = realGet(...args);
                if (!hooked) {
                  hooked = true;
                  try { runA(); } catch (err) {
                    if (!(err instanceof Error && 'code' in err && err.code === 'SQLITE_BUSY')) throw err;
                    aDeferred = true;
                  }
                }
                return row;
              },
            });
          };
        },
      }) as Db;
      ensureDefaultPrompts(bInterleaved, 'aporia', { persona: 'new default' });
      if (aDeferred) runA();
      expect(hooked).toBe(true);
      expect(aDeferred).toBe(true);
      expect(listPromptVersions(a, 'aporia', 'persona').map((v) => [v.version, v.body, v.active])).toEqual([
        [2, 'new default', true],
        [1, 'old default', false],
      ]);
    } finally {
      a.close();
      b.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
