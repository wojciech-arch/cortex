import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type { Db } from '@cortex/platform-db';
import { decryptToken, encryptToken } from './share-link-crypto';

export interface ShareLinkInfo {
  id: string;
  label: string;
  maxUses: number | null;
  uses: number;
  expiresAt: string | null;
  revokedAt: string | null;
  createdAt: string;
  status: ShareLinkStatus;
  /** True when the stored token can be revealed: the link is active and was created with an encrypted token. */
  copyable: boolean;
}

export type ShareLinkStatus = 'active' | 'used-up' | 'expired' | 'revoked';

const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

export function createShareLink(
  db: Db, input: { app: string; label: string; maxUses: number | null; expiresAt: Date | null; createdBy: string }, tokenKey: Buffer,
): { id: string; token: string } {
  if (input.maxUses !== null && (!Number.isInteger(input.maxUses) || input.maxUses < 1)) {
    throw new Error('Max uses must be a whole number ≥ 1, or empty for unlimited.');
  }
  const id = randomUUID();
  const token = randomBytes(24).toString('base64url');
  db.prepare(`INSERT INTO share_link (id, app, token_hash, token_enc, label, max_uses, expires_at, created_by, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(id, input.app, hashToken(token), encryptToken(tokenKey, id, token), input.label, input.maxUses, input.expiresAt?.toISOString() ?? null, input.createdBy, new Date().toISOString());
  return { id, token };
}

/** The app a token belongs to, whatever its state; does not count as a use. */
export function peekShareLinkApp(db: Db, token: string): string | null {
  const v = db.prepare('SELECT app FROM share_link WHERE token_hash = ?').pluck().get(hashToken(token));
  return typeof v === 'string' ? v : null;
}

/** The link id for a token within one app, whatever its state; does not count as a use. */
export function shareLinkIdForToken(db: Db, app: string, token: string): string | null {
  const v = db.prepare('SELECT id FROM share_link WHERE token_hash = ? AND app = ?').pluck().get(hashToken(token), app);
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

interface ListRow extends Omit<ShareLinkInfo, 'status' | 'copyable'> { tokenEnc: string | null; tokenHash: string }

const statusOf = (r: { revokedAt: string | null; expiresAt: string | null; maxUses: number | null; uses: number }, iso: string): ShareLinkStatus =>
  r.revokedAt ? 'revoked' : r.expiresAt && r.expiresAt <= iso ? 'expired' : r.maxUses !== null && r.uses >= r.maxUses ? 'used-up' : 'active';

/** Null unless the stored token decrypts and still hashes to the row's token_hash, so a swapped ciphertext is never served. */
function openToken(tokenKey: Buffer, id: string, tokenEnc: string | null, tokenHash: string): string | null {
  if (!tokenEnc) return null;
  const token = decryptToken(tokenKey, id, tokenEnc);
  return token !== null && hashToken(token) === tokenHash ? token : null;
}

export function listShareLinks(db: Db, app: string, now: Date, tokenKey: Buffer): ShareLinkInfo[] {
  const rows = db.prepare(`SELECT id, label, max_uses AS maxUses, uses, expires_at AS expiresAt, revoked_at AS revokedAt, created_at AS createdAt,
    token_enc AS tokenEnc, token_hash AS tokenHash FROM share_link WHERE app = ? ORDER BY created_at DESC`).all(app) as ListRow[];
  const iso = now.toISOString();
  return rows.map(({ tokenEnc, tokenHash, ...r }) => {
    const status = statusOf(r, iso);
    return { ...r, status, copyable: status === 'active' && openToken(tokenKey, r.id, tokenEnc, tokenHash) !== null };
  });
}

/** The raw token of one active link, or null when it cannot be shown: wrong app, not active, legacy row, or undecryptable. */
export function revealShareLinkToken(db: Db, tokenKey: Buffer, app: string, id: string, now: Date = new Date()): string | null {
  const row = db.prepare(`SELECT max_uses AS maxUses, uses, expires_at AS expiresAt, revoked_at AS revokedAt, token_enc AS tokenEnc, token_hash AS tokenHash
    FROM share_link WHERE id = ? AND app = ?`).get(id, app) as
    | { maxUses: number | null; uses: number; expiresAt: string | null; revokedAt: string | null; tokenEnc: string | null; tokenHash: string }
    | undefined;
  if (!row || statusOf(row, now.toISOString()) !== 'active') return null;
  return openToken(tokenKey, id, row.tokenEnc, row.tokenHash);
}

export function revokeShareLink(db: Db, app: string, id: string): void {
  const r = db.prepare('UPDATE share_link SET revoked_at = ? WHERE id = ? AND app = ? AND revoked_at IS NULL').run(new Date().toISOString(), id, app);
  if (r.changes === 0) throw new Error('Share link not found or already revoked. Reload the list.');
}
