import { parseAppMeta } from '@cortex/platform-core';
import { describe, expect, it } from 'vitest';
import { createDiscussion, listForUser } from '../src/server/discussions';
import { meta, server } from '../src/server';
import { freshDb } from './helpers';

describe('server entry', () => {
  it('registers migrations, prompts, scenarios and user cleanup', () => {
    const db = freshDb();
    const revoked: { id: string; discussions: unknown }[] = [];
    const revoke = (id: string) => { revoked.push({ id, discussions: db.prepare('SELECT count(*) FROM discussion').pluck().get() }); };
    const result = server({
      meta: parseAppMeta(meta), db, ai: { run: async () => ({ kind: 'ok', text: '' }) },
      requireRole: () => (_q, _s, n) => n(), currentUser: () => { throw new Error('unused'); },
      users: { lookup: () => [] }, invites: { create: () => ({ id: 'l', url: 'u' }), url: () => null, idForToken: () => null, revoke },
      log: { info: () => {}, warn: () => {}, error: () => {} },
    });
    expect(result.migrations.length).toBeGreaterThan(0);
    expect(Object.keys(result.prompts ?? {}).sort()).toEqual(['casefile', 'interviewer', 'story', 'topic']);
    expect(result.scenarios).toHaveLength(6);
    createDiscussion(db, { userId: 'gone', topic: 'Holiday planning', locale: 'pl', inviteId: 'i1', inviteExpiresAt: new Date('2027-01-01') }, new Date('2026-12-05'));
    result.onUserDeleted?.('gone');
    expect(listForUser(db, 'gone')).toEqual([]);
    expect(revoked).toEqual([{ id: 'i1', discussions: 1 }]);
  });
});
