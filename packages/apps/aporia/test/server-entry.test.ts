import { describe, expect, it } from 'vitest';
import request from 'supertest';
import express from 'express';
import { parseAppMeta } from '@cortex/platform-core';
import { server, meta } from '../src/server';
import { SCENARIOS, DEFAULT_PERSONA } from '../src/server/persona';
import { createSession } from '../src/server/sessions';
import { updateRule } from '../src/server/rules';
import { setSpreadStatus } from '../src/server/admin';
import { testApp } from './route-helpers';
import { freshDb } from './helpers';

describe('server entry', () => {
  it('exports a valid meta and the persona prompt', () => {
    expect(parseAppMeta(meta).slug).toBe('aporia');
    const db = freshDb();
    const result = server({
      meta: parseAppMeta(meta), db, ai: { run: async () => ({ kind: 'ok', text: '' }) },
      requireRole: () => (_q, _s, n) => n(), currentUser: () => { throw new Error('unused'); },
      users: { lookup: () => [] }, invites: { create: () => { throw new Error('aporia does not create invites'); }, url: () => null, idForToken: () => null, revoke: () => {} },
      log: { info: () => {}, warn: () => {}, error: () => {} },
    });
    expect(result.prompts).toEqual({ persona: DEFAULT_PERSONA });
    expect(result.migrations.map((m) => m.id)).toEqual(['0001', '0002', '0003', '0004', '0005', '0006', '0007', '0008', '0009', '0010', '0011', '0012']);
    createSession(db, { userId: 'gone', locale: 'pl', situation: 'Wystarczająco długi opis sytuacji.', spreadSlug: 'pojedynczy-wglad' }, new Date());
    updateRule(db, 'manifest-1', { title: 'T', body: 'B' }, 'gone', new Date(), 'Gone Admin');
    setSpreadStatus(db, 1, 'published', { id: 'gone', name: 'Gone Admin' }, new Date());
    result.onUserDeleted?.('gone');
    expect(db.prepare('SELECT count(*) FROM session').pluck().get()).toBe(0);
    expect(db.prepare(`SELECT updated_by, updated_by_name FROM rule WHERE id = 'manifest-1'`).get()).toEqual({ updated_by: null, updated_by_name: null });
    expect(db.prepare('SELECT updated_by, updated_by_name FROM spread WHERE id = 1').get()).toEqual({ updated_by: null, updated_by_name: null });
  });

  it('onUserDeleted is idempotent', () => {
    const db = freshDb();
    const result = server({
      meta: parseAppMeta(meta), db, ai: { run: async () => ({ kind: 'ok', text: '' }) },
      requireRole: () => (_q, _s, n) => n(), currentUser: () => { throw new Error('unused'); },
      users: { lookup: () => [] }, invites: { create: () => { throw new Error('aporia does not create invites'); }, url: () => null, idForToken: () => null, revoke: () => {} },
      log: { info: () => {}, warn: () => {}, error: () => {} },
    });
    expect(() => { result.onUserDeleted?.('nobody'); result.onUserDeleted?.('nobody'); }).not.toThrow();
  });

  it('routes /admin to admins only and keeps user routes for members', async () => {
    const { ctx } = testApp({ run: async () => ({ kind: 'ok' as const, text: '' }) });
    const app = express();
    app.use(express.json());
    app.use(server(ctx).router);
    const admin = await request(app).get('/admin/settings').set('x-test-user', 'a').set('x-test-role', 'admin');
    expect(admin.status).toBe(200);
    const member = await request(app).get('/admin/settings').set('x-test-user', 'm').set('x-test-role', 'member');
    expect(member.status).toBe(403);
    const home = await request(app).get('/home').set('x-test-user', 'a').set('x-test-role', 'admin');
    expect(home.status).toBe(200);
    expect((await request(app).get('/admin/settings')).status).toBe(401);
  });

  it('has at least 6 scenarios including a prediction request and a crisis signal', () => {
    expect(SCENARIOS.length).toBeGreaterThanOrEqual(6);
    expect(SCENARIOS.map((s) => s.id)).toEqual(expect.arrayContaining(['prediction', 'crisis']));
    for (const s of SCENARIOS) expect(s.task).toBe('reading');
  });
});
