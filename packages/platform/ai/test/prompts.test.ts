import { describe, expect, it } from 'vitest';
import { openDb, runMigrations } from '@cortex/platform-db';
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
