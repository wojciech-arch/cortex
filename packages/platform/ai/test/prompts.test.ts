import { describe, expect, it } from 'vitest';
import { openDb, runMigrations } from '@cortex/platform-db';
import { activatePromptVersion, aiMigrations, createPromptVersion, ensureDefaultPrompts, getActivePrompt, listPromptVersions } from '../src';

const fresh = () => { const db = openDb(':memory:'); runMigrations(db, aiMigrations); return db; };

describe('prompt versions', () => {
  it('seeds a default once as active version 1', () => {
    const db = fresh();
    ensureDefaultPrompts(db, 'aporia', { persona: 'v1 text' });
    ensureDefaultPrompts(db, 'aporia', { persona: 'changed default' });
    expect(getActivePrompt(db, 'aporia', 'persona')).toBe('v1 text');
    expect(listPromptVersions(db, 'aporia', 'persona')).toHaveLength(1);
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
