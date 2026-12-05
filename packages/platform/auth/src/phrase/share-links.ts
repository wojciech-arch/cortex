import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type { Db } from '@cortex/platform-db';

export interface ShareLinkInfo {
  id: string;
  label: string;
  maxUses: number | null;
  uses: number;
  expiresAt: string | null;
  revokedAt: string | null;
  createdAt: string;
  status: ShareLinkStatus;
}

export type ShareLinkStatus = 'active' | 'used-up' | 'expired' | 'revoked';

const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

export function createShareLink(
  db: Db, input: { app: string; label: string; maxUses: number | null; expiresAt: Date | null; createdBy: string },
): { id: string; token: string } {
  if (input.maxUses !== null && (!Number.isInteger(input.maxUses) || input.maxUses < 1)) {
    throw new Error('Max uses must be a whole number ≥ 1, or empty for unlimited.');
  }
  const id = randomUUID();
  const token = randomBytes(24).toString('base64url');
  db.prepare(`INSERT INTO share_link (id, app, token_hash, label, max_uses, expires_at, created_by, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(id, input.app, hashToken(token), input.label, input.maxUses, input.expiresAt?.toISOString() ?? null, input.createdBy, new Date().toISOString());
  return { id, token };
}

/** The app a token belongs to, whatever its state; does not count as a use. */
export function peekShareLinkApp(db: Db, token: string): string | null {
  const v = db.prepare('SELECT app FROM share_link WHERE token_hash = ?').pluck().get(hashToken(token));
  return typeof v === 'string' ? v : null;
}

export type ConsumeShareLinkResult = { ok: true; app: string } | { ok: false; reason: 'invalid' | 'expired' | 'revoked' | 'exhausted' };

interface ShareLinkRow { id: string; app: string; expires_at: string | null; revoked_at: string | null }

export function consumeShareLink(db: Db, token: string, now: Date): ConsumeShareLinkResult {
  // IMMEDIATE takes the write lock before the read, so two hosts on one database cannot both pass the use check.
  return db.transaction((): ConsumeShareLinkResult => {
    const row = db.prepare('SELECT id, app, expires_at, revoked_at FROM share_link WHERE token_hash = ?').get(hashToken(token)) as
      | ShareLinkRow
      | undefined;
    if (!row) return { ok: false, reason: 'invalid' };
    if (row.revoked_at) return { ok: false, reason: 'revoked' };
    if (row.expires_at && row.expires_at <= now.toISOString()) return { ok: false, reason: 'expired' };
    const updated = db.prepare('UPDATE share_link SET uses = uses + 1 WHERE id = ? AND (max_uses IS NULL OR uses < max_uses)').run(row.id);
    if (updated.changes === 0) return { ok: false, reason: 'exhausted' };
    return { ok: true, app: row.app };
  }).immediate();
}

export function listShareLinks(db: Db, app: string, now: Date = new Date()): ShareLinkInfo[] {
  const rows = db.prepare(`SELECT id, label, max_uses AS maxUses, uses, expires_at AS expiresAt, revoked_at AS revokedAt, created_at AS createdAt
    FROM share_link WHERE app = ? ORDER BY created_at DESC`).all(app) as Omit<ShareLinkInfo, 'status'>[];
  const iso = now.toISOString();
  return rows.map((r) => ({
    ...r,
    status: r.revokedAt ? 'revoked' : r.expiresAt && r.expiresAt <= iso ? 'expired' : r.maxUses !== null && r.uses >= r.maxUses ? 'used-up' : 'active',
  }));
}

export function revokeShareLink(db: Db, app: string, id: string): void {
  const r = db.prepare('UPDATE share_link SET revoked_at = ? WHERE id = ? AND app = ? AND revoked_at IS NULL').run(new Date().toISOString(), id, app);
  if (r.changes === 0) throw new Error('Share link not found or already revoked. Reload the list.');
}
