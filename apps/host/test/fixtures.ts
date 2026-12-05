import { Router } from 'express';
import type { AppServerModule, RegistryEntry } from '@cortex/platform-server';

const meta = (slug: string, access: 'invite' | 'link-phrase') => ({
  slug, name: { pl: slug, en: slug }, description: { pl: 'd', en: 'd' }, icon: `/${slug}.svg`,
  roles: ['admin', 'member'], access, aiTasks: { echo: { tier: 'trivial', description: 'echo' } },
});

const goodModule = (slug: string, access: 'invite' | 'link-phrase'): AppServerModule => ({
  meta: meta(slug, access),
  server: (ctx) => {
    const router = Router();
    router.get('/ping', ctx.requireRole('member'), (_req, res) => {
      res.json({ pong: true, user: ctx.currentUser(res).id, rows: ctx.db.prepare('SELECT count(*) FROM note').pluck().get() });
    });
    router.get('/admin-only', ctx.requireRole('admin'), (_req, res) => { res.json({ ok: true }); });
    router.get('/boom', ctx.requireRole('member'), () => { throw new Error('handler exploded'); });
    return {
      router,
      migrations: [{ id: '0001', description: 'note', up: (db) => db.exec('CREATE TABLE note (id INTEGER PRIMARY KEY)') }],
      onUserDeleted: (userId) => { deleted.push(`${slug}:${userId}`); },
    };
  },
});

export const deleted: string[] = [];

export const registry: RegistryEntry[] = [
  { slug: 'good', load: async () => goodModule('good', 'link-phrase') },
  { slug: 'other', load: async () => goodModule('other', 'invite') },
  { slug: 'broken', load: async () => ({
    meta: meta('broken', 'invite'),
    server: () => ({ router: Router(), migrations: [{ id: '0001', description: 'bad', up: () => { throw new Error('migration exploded'); } }] }),
  }) },
  { slug: 'badmeta', load: async () => ({ meta: { slug: 'BAD' }, server: () => ({ router: Router(), migrations: [] }) }) },
];
