import { expect, it } from 'vitest';
import { parseAppMeta } from '@cortex/platform-core';
import { meta } from '../src/meta';
import { freshDb } from './helpers';

it('declares a valid link-phrase app with the four AI tasks', () => {
  const m = parseAppMeta(meta);
  expect(m.slug).toBe('between');
  expect(m.access).toBe('link-phrase');
  expect(m.aiTasks).toMatchObject({
    interview: { tier: 'reasoning' }, casefile: { tier: 'regular' }, story: { tier: 'reasoning' }, topic: { tier: 'regular' },
  });
});

it('creates every table of the spec', () => {
  const db = freshDb();
  const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").pluck().all();
  expect(tables).toEqual(expect.arrayContaining(['case_file', 'discussion', 'invite', 'message', 'participant', 'round', 'safety_flag', 'side_state']));
});

it('refuses a third side and a duplicate participant', () => {
  const db = freshDb();
  db.prepare("INSERT INTO discussion (id, topic, created_by, state, created_at) VALUES ('d', 't', 'u1', 'waiting', 'x')").run();
  db.prepare("INSERT INTO participant (discussion_id, user_id, side, locale, joined_at) VALUES ('d', 'u1', 'a', 'pl', 'x')").run();
  expect(() => db.prepare("INSERT INTO participant (discussion_id, user_id, side, locale, joined_at) VALUES ('d', 'u2', 'c', 'pl', 'x')").run()).toThrow();
  expect(() => db.prepare("INSERT INTO participant (discussion_id, user_id, side, locale, joined_at) VALUES ('d', 'u1', 'b', 'pl', 'x')").run()).toThrow();
});

it('marks bring-closer questions with a nullable event column', () => {
  const db = freshDb();
  const cols = db.prepare("SELECT name, \"notnull\" AS required FROM pragma_table_info('message')").all() as { name: string; required: number }[];
  expect(cols).toContainEqual({ name: 'closer_event', required: 0 });
});
