import { describe, expect, it } from 'vitest';
import { openDb, runMigrations } from '@cortex/platform-db';
import { authMigrations } from '../src/migrations';
import { deriveShareLinkKey } from '../src/phrase/share-link-crypto';
import { consumeShareLink, createShareLink as create, listShareLinks, revealShareLinkToken, revokeShareLink, shareLinkIdForToken } from '../src/phrase/share-links';

const fresh = () => { const db = openDb(':memory:'); runMigrations(db, authMigrations); return db; };
const now = new Date('2026-12-05T10:00:00Z');
const key = deriveShareLinkKey('s'.repeat(40));
const createShareLink = (db: ReturnType<typeof fresh>, input: Parameters<typeof create>[1]) => create(db, input, key);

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
    const [l] = listShareLinks(db, 'aporia', now, key);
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
    const byLabel = Object.fromEntries(listShareLinks(db, 'aporia', now, key).map((l) => [l.label, l.status]));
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

  describe('revealing a token', () => {
    const base = { app: 'aporia', maxUses: null, expiresAt: null, createdBy: 'u' };
    const future = new Date('2026-12-06T00:00:00Z');

    it('stores token_enc and reveals the token that consume accepts', () => {
      const db = fresh();
      const { id, token } = createShareLink(db, { ...base, label: 'a' });
      expect(db.prepare('SELECT token_enc FROM share_link WHERE id = ?').pluck().get(id)).toMatch(/^v1\./);
      expect(revealShareLinkToken(db, key, 'aporia', id, now)).toBe(token);
      expect(consumeShareLink(db, token, now)).toEqual({ ok: true, app: 'aporia' });
    });
    it('reveals while uses remain and stops once the link is used up', () => {
      const db = fresh();
      const { id, token } = createShareLink(db, { ...base, label: 'a', maxUses: 1 });
      expect(revealShareLinkToken(db, key, 'aporia', id, now)).toBe(token);
      consumeShareLink(db, token, now);
      expect(revealShareLinkToken(db, key, 'aporia', id, now)).toBeNull();
    });
    it('returns null for revoked, expired, other-app, unknown and legacy links', () => {
      const db = fresh();
      const revoked = createShareLink(db, { ...base, label: 'r' });
      revokeShareLink(db, 'aporia', revoked.id);
      const expired = createShareLink(db, { ...base, label: 'e', expiresAt: new Date('2026-12-04T00:00:00Z') });
      const other = createShareLink(db, { ...base, label: 'o' });
      const legacy = createShareLink(db, { ...base, label: 'l', expiresAt: future });
      db.prepare('UPDATE share_link SET token_enc = NULL WHERE id = ?').run(legacy.id);
      expect(revealShareLinkToken(db, key, 'aporia', revoked.id, now)).toBeNull();
      expect(revealShareLinkToken(db, key, 'aporia', expired.id, now)).toBeNull();
      expect(revealShareLinkToken(db, key, 'other', other.id, now)).toBeNull();
      expect(revealShareLinkToken(db, key, 'aporia', 'missing', now)).toBeNull();
      expect(revealShareLinkToken(db, key, 'aporia', legacy.id, now)).toBeNull();
    });
    it('returns null after the secret changed, while the link itself still works', () => {
      const db = fresh();
      const { id, token } = createShareLink(db, { ...base, label: 'a' });
      expect(revealShareLinkToken(db, deriveShareLinkKey('new'.repeat(14)), 'aporia', id, now)).toBeNull();
      expect(consumeShareLink(db, token, now)).toMatchObject({ ok: true });
    });
    it('returns null when the decrypted token does not match the stored hash', () => {
      const db = fresh();
      const { id } = createShareLink(db, { ...base, label: 'a' });
      db.prepare('UPDATE share_link SET token_hash = ? WHERE id = ?').run('0'.repeat(64), id);
      expect(revealShareLinkToken(db, key, 'aporia', id, now)).toBeNull();
    });
    it('lists copyable false when the stored token no longer decrypts', () => {
      const db = fresh();
      createShareLink(db, { ...base, label: 'a' });
      const [l] = listShareLinks(db, 'aporia', now, deriveShareLinkKey('new'.repeat(14)));
      expect(l?.copyable).toBe(false);
      expect(listShareLinks(db, 'aporia', now, key)[0]?.copyable).toBe(true);
    });
    it('lists copyable only for active links that hold an encrypted token', () => {
      const db = fresh();
      createShareLink(db, { ...base, label: 'fresh' });
      const legacy = createShareLink(db, { ...base, label: 'legacy' });
      db.prepare('UPDATE share_link SET token_enc = NULL WHERE id = ?').run(legacy.id);
      const gone = createShareLink(db, { ...base, label: 'gone' });
      revokeShareLink(db, 'aporia', gone.id);
      const copyable = Object.fromEntries(listShareLinks(db, 'aporia', now, key).map((l) => [l.label, l.copyable]));
      expect(copyable).toEqual({ fresh: true, legacy: false, gone: false });
    });
  });
  it('finds the link id of a token only within its own app', () => {
    const db = fresh();
    const { id, token } = createShareLink(db, { app: 'between', label: 'x', maxUses: 1, expiresAt: null, createdBy: 'u1' });
    expect(shareLinkIdForToken(db, 'between', token)).toBe(id);
    expect(shareLinkIdForToken(db, 'aporia', token)).toBeNull();
    expect(shareLinkIdForToken(db, 'between', 'not-a-token')).toBeNull();
  });
});
