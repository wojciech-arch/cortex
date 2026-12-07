import { Router } from 'express';
import { CLIENT_IP_HEADER } from '@cortex/platform-auth';
import type { AppServerModule, RegistryEntry } from '@cortex/platform-server';

type Access = 'invite' | 'link-phrase';

const meta = (slug: string, access: Access) => ({
  slug, name: { pl: slug, en: slug }, description: { pl: 'd', en: 'd' }, icon: `/${slug}.svg`,
  roles: ['admin', 'member'], access, aiTasks: { echo: { tier: 'trivial', description: 'echo' } },
});

export const deleted: string[] = [];

const goodModule = (slug: string, access: Access, onUserDeleted?: (userId: string) => void): AppServerModule => ({
  meta: meta(slug, access),
  server: (ctx) => {
    const router = Router();
    router.get('/ping', ctx.requireRole('member'), (_req, res) => {
      res.json({ pong: true, user: ctx.currentUser(res).id, rows: ctx.db.prepare('SELECT count(*) FROM note').pluck().get() });
    });
    router.get('/admin-only', ctx.requireRole('admin'), (_req, res) => { res.json({ ok: true }); });
    router.get('/boom', ctx.requireRole('member'), () => { throw new Error('handler exploded'); });
    router.get('/async-boom', ctx.requireRole('member'), async () => {
      await Promise.resolve();
      throw new Error('async handler exploded');
    });
    router.get('/half-sent', ctx.requireRole('member'), (_req, res) => {
      res.write('partial');
      throw new Error('failed mid-response');
    });
    router.get('/no-guard', (_req, res) => { res.json({ user: ctx.currentUser(res).id }); });
    router.get('/client-ip', (req, res) => { res.json({ header: req.headers[CLIENT_IP_HEADER] ?? null, ip: req.ip ?? null }); });
    router.post('/echo', ctx.requireRole('member'), (req, res) => { res.json(req.body); });
    router.post('/invite', ctx.requireRole('member'), (_req, res) => {
      const inv = ctx.invites.create({ label: 'fixture invite', expiresAt: new Date(Date.now() + 86_400_000), createdBy: ctx.currentUser(res).id });
      res.json(inv);
    });
    router.get('/invite/:id', ctx.requireRole('member'), (req, res) => { res.json({ url: ctx.invites.url(String(req.params['id'])) }); });
    router.post('/invite-id', ctx.requireRole('member'), (req, res) => { res.json({ id: ctx.invites.idForToken(String(req.body.token)) }); });
    router.delete('/invite/:id', ctx.requireRole('member'), (req, res) => { ctx.invites.revoke(String(req.params['id'])); res.status(204).end(); });
    return {
      router,
      migrations: [{ id: '0001', description: 'note', up: (db) => db.exec('CREATE TABLE note (id INTEGER PRIMARY KEY)') }],
      prompts: { persona: 'P1' },
      scenarios: [{ id: 's1', title: 'hello', task: 'echo', locale: 'pl', preamble: 'APP-SAFEGUARDS', system: 'say hi', messages: [{ role: 'user', content: 'hi' }] }],
      onUserDeleted: onUserDeleted ?? ((userId) => { deleted.push(`${slug}:${userId}`); }),
    };
  },
});

const good: RegistryEntry = { slug: 'good', load: async () => goodModule('good', 'link-phrase') };
const other: RegistryEntry = { slug: 'other', load: async () => goodModule('other', 'invite') };

export const registry: RegistryEntry[] = [
  good,
  other,
  { slug: 'broken', load: async () => ({
    meta: meta('broken', 'invite'),
    server: () => ({ router: Router(), migrations: [{ id: '0001', description: 'bad', up: () => { throw new Error('migration exploded'); } }] }),
  }) },
  { slug: 'badmeta', load: async () => ({ meta: { slug: 'BAD' }, server: () => ({ router: Router(), migrations: [] }) }) },
];

export const healthyRegistry: RegistryEntry[] = [good, other];

/** Each entry fails at a different load stage; `org-fails` loads but its organization insert is refused by a test trigger. */
export const failingRegistry: RegistryEntry[] = [
  good,
  { slug: 'server-throws', load: async () => ({ meta: meta('server-throws', 'invite'), server: () => { throw new Error('server factory exploded'); } }) },
  { slug: 'load-rejects', load: () => Promise.reject(new Error('module import exploded')) },
  { slug: 'bad-role', load: async () => ({
    meta: meta('bad-role', 'invite'),
    server: (ctx) => {
      const router = Router();
      router.get('/x', ctx.requireRole('editor'), (_req, res) => { res.json({}); });
      return { router, migrations: [] };
    },
  }) },
  { slug: 'org-fails', load: async () => goodModule('org-fails', 'invite') },
];

export const faultyDeleteRegistry: RegistryEntry[] = [
  good,
  { slug: 'faulty-delete', load: async () => goodModule('faulty-delete', 'invite', () => { throw new Error('app cleanup exploded'); }) },
];
