import { describe, expect, it } from 'vitest';
import { openDb, runMigrations } from '@cortex/platform-db';
import { authMigrations } from '../src/migrations';
import { consumeShareLink, createShareLink, listShareLinks, revokeShareLink } from '../src/phrase/share-links';

const fresh = () => { const db = openDb(':memory:'); runMigrations(db, authMigrations); return db; };
const now = new Date('2026-12-05T10:00:00Z');

describe('share links', () => {
  it('stores only a hash of the token', () => {
    const db = fresh();
    const { token } = createShareLink(db, { app: 'aporia', label: 'beta', maxUses: null, expiresAt: null, createdBy: 'u' });
    expect(db.prepare('SELECT count(*) FROM share_link WHERE token_hash = ?').pluck().get(token)).toBe(0);
    expect(consumeShareLink(db, token, now)).toEqual({ ok: true, app: 'aporia' });
  });
  it('consume is atomic at the use limit', () => {
    const db = fresh();
    const { token } = createShareLink(db, { app: 'aporia', label: 'one', maxUses: 1, expiresAt: null, createdBy: 'u' });
    const results = [consumeShareLink(db, token, now), consumeShareLink(db, token, now)];
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(results[1]).toEqual({ ok: false, reason: 'exhausted' });
  });
  it('rejects expired, revoked and unknown tokens', () => {
    const db = fresh();
    const exp = createShareLink(db, { app: 'aporia', label: 'e', maxUses: null, expiresAt: new Date('2026-12-01T00:00:00Z'), createdBy: 'u' });
    const rev = createShareLink(db, { app: 'aporia', label: 'r', maxUses: null, expiresAt: null, createdBy: 'u' });
    revokeShareLink(db, 'aporia', rev.id);
    expect(consumeShareLink(db, exp.token, now)).toEqual({ ok: false, reason: 'expired' });
    expect(consumeShareLink(db, rev.token, now)).toEqual({ ok: false, reason: 'revoked' });
    expect(consumeShareLink(db, 'nope', now)).toEqual({ ok: false, reason: 'invalid' });
  });
  it('lists links without tokens', () => {
    const db = fresh();
    createShareLink(db, { app: 'aporia', label: 'beta', maxUses: 30, expiresAt: null, createdBy: 'u' });
    const [l] = listShareLinks(db, 'aporia');
    expect(l).toMatchObject({ label: 'beta', maxUses: 30, uses: 0 });
    expect(JSON.stringify(l)).not.toMatch(/token/);
  });
  it('reports active, used-up, expired and revoked status', () => {
    const db = fresh();
    const mk = (label: string, maxUses: number | null, expiresAt: Date | null) =>
      createShareLink(db, { app: 'aporia', label, maxUses, expiresAt, createdBy: 'u' });
    mk('active', null, new Date('2026-12-06T00:00:00Z'));
    const used = mk('used', 1, null);
    mk('expired', null, new Date('2026-12-04T00:00:00Z'));
    const revoked = mk('revoked', null, new Date('2026-12-04T00:00:00Z'));
    expect(consumeShareLink(db, used.token, now)).toMatchObject({ ok: true });
    revokeShareLink(db, 'aporia', revoked.id);
    const byLabel = Object.fromEntries(listShareLinks(db, 'aporia', now).map((l) => [l.label, l.status]));
    expect(byLabel).toEqual({ active: 'active', used: 'used-up', expired: 'expired', revoked: 'revoked' });
  });
  it('rejects a non-positive or fractional use limit', () => {
    const db = fresh();
    for (const maxUses of [0, -1, 1.5]) {
      expect(() => createShareLink(db, { app: 'aporia', label: 'x', maxUses, expiresAt: null, createdBy: 'u' })).toThrow(/whole number/);
    }
  });
  it('revoking an unknown link or another app\'s link fails', () => {
    const db = fresh();
    const { id } = createShareLink(db, { app: 'aporia', label: 'x', maxUses: null, expiresAt: null, createdBy: 'u' });
    expect(() => revokeShareLink(db, 'other', id)).toThrow(/not found/);
    revokeShareLink(db, 'aporia', id);
    expect(() => revokeShareLink(db, 'aporia', id)).toThrow(/already revoked/);
  });
});
