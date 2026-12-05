import type { Db } from '@cortex/platform-db';
import type { CortexAuth } from './auth';

const RANK: Record<string, number> = { owner: 3, admin: 2, member: 1 };

export function roleSatisfies(actual: string | null, required: string): boolean {
  if (actual === null) return false;
  if (actual === required) return true;
  const a = RANK[actual];
  const r = RANK[required];
  if (r !== undefined) return a !== undefined && a >= r;
  return a !== undefined && a >= 2;
}

export function getOrganizationId(db: Db, appSlug: string): string | null {
  const v = db.prepare('SELECT id FROM organization WHERE slug = ?').pluck().get(appSlug);
  return typeof v === 'string' ? v : null;
}

export function getAppRole(db: Db, appSlug: string, userId: string): string | null {
  const v = db.prepare(`SELECT m.role FROM member m JOIN organization o ON o.id = m.organizationId
    WHERE o.slug = ? AND m.userId = ?`).pluck().get(appSlug, userId);
  return typeof v === 'string' ? v : null;
}

export function isAnonymousUser(db: Db, userId: string): boolean {
  return db.prepare('SELECT 1 FROM phrase_credential WHERE user_id = ?').pluck().get(userId) !== undefined;
}

export function findSuperadminId(db: Db): string | null {
  const v = db.prepare(`SELECT id FROM user WHERE role = 'admin' ORDER BY createdAt LIMIT 1`).pluck().get();
  return typeof v === 'string' ? v : null;
}

export async function ensureAppOrganizations(auth: CortexAuth, db: Db, apps: { slug: string; name: string }[]): Promise<void> {
  const owner = findSuperadminId(db);
  if (!owner) return;
  for (const app of apps) {
    if (getOrganizationId(db, app.slug)) continue;
    await auth.api.createOrganization({ body: { name: app.name, slug: app.slug, userId: owner } });
  }
}
