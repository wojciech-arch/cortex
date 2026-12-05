import type { PublicUser } from '@cortex/platform-core';
import type { Db } from '@cortex/platform-db';

export function lookupUsers(db: Db, ids: readonly string[]): PublicUser[] {
  if (ids.length === 0) return [];
  const rows = db.prepare(`SELECT u.id, u.name, (p.user_id IS NOT NULL) AS anon FROM user u
    LEFT JOIN phrase_credential p ON p.user_id = u.id WHERE u.id IN (${ids.map(() => '?').join(',')})`).all(...ids) as { id: string; name: string; anon: number }[];
  return rows.map((r) => ({ id: r.id, name: r.anon ? `anonymous ${r.id.slice(0, 6)}` : r.name, isAnonymous: r.anon === 1 }));
}
