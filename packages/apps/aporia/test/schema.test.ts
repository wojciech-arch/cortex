import { describe, expect, it } from 'vitest';
import { META } from '../src/meta';
import { getSettings, setSettings } from '../src/server/settings';
import { openDb, runMigrations } from '@cortex/platform-db';
import { migrations } from '../src/server/migrations';
import { freshDb } from './helpers';

describe('meta', () => {
  it('is a valid link-phrase app with a reading task', () => {
    expect(META).toMatchObject({ slug: 'aporia', access: 'link-phrase', aiTasks: { reading: { tier: 'reasoning' } } });
  });
});

describe('seed', () => {
  it('seeds 9 published Polish cards, 4 of them Major Arcana', () => {
    const db = freshDb();
    expect(db.prepare(`SELECT count(*) FROM card WHERE status = 'published'`).pluck().get()).toBe(9);
    expect(db.prepare(`SELECT count(*) FROM card WHERE "group" = 'major'`).pluck().get()).toBe(4);
    expect(db.prepare(`SELECT count(*) FROM card_text WHERE locale = 'pl'`).pluck().get()).toBe(9);
    expect(db.prepare(`SELECT count(*) FROM card_text WHERE locale = 'en'`).pluck().get()).toBe(0);
  });
  it('keeps the authored text verbatim', () => {
    const db = freshDb();
    const q = db.prepare(`SELECT question FROM card_text WHERE card_id = 'architekt' AND locale = 'pl'`).pluck().get();
    expect(q).toBe('Czy rozwiązuję problem, czy tworzę coraz bardziej wyrafinowany sposób, żeby go nie poczuć?');
  });
  it('seeds three spreads with positions matching their card count; only the single one published', () => {
    const db = freshDb();
    const spreads = db.prepare('SELECT slug, card_count, status FROM spread ORDER BY sort').all();
    expect(spreads).toEqual([
      { slug: 'pojedynczy-wglad', card_count: 1, status: 'published' },
      { slug: 'slepy-punkt', card_count: 3, status: 'draft' },
      { slug: 'anatomia-decyzji', card_count: 5, status: 'draft' },
    ]);
    const positions = db.prepare(`SELECT s.slug, count(*) AS n FROM spread_position p JOIN spread s ON s.id = p.spread_id
      WHERE p.locale = 'pl' GROUP BY s.slug`).all() as { slug: string; n: number }[];
    expect(Object.fromEntries(positions.map((p) => [p.slug, p.n]))).toEqual({ 'pojedynczy-wglad': 1, 'slepy-punkt': 3, 'anatomia-decyzji': 5 });
  });
});

describe('settings', () => {
  it('has defaults and validates ranges', () => {
    const db = freshDb();
    expect(getSettings(db)).toEqual({ sessionsPerDay: 5, turnsPerCard: 6, checkinDays: 3 });
    expect(setSettings(db, { turnsPerCard: 8 }).turnsPerCard).toBe(8);
    expect(() => setSettings(db, { turnsPerCard: 11 })).toThrow(/1 and 10/);
    expect(() => setSettings(db, { sessionsPerDay: 0 })).toThrow(/Sessions per day/);
  });
});

describe('session_start migration', () => {
  it('backfills one start per existing session', () => {
    const db = openDb(':memory:');
    runMigrations(db, migrations.filter((m) => m.id < '0003'));
    db.prepare(`INSERT INTO session (id, user_id, locale, situation, spread_id, status, created_at)
      VALUES ('s1', 'u1', 'pl', 'x', (SELECT id FROM spread LIMIT 1), 'open', '2026-12-05T09:00:00.000Z')`).run();
    runMigrations(db, migrations);
    expect(db.prepare('SELECT user_id, started_at FROM session_start').all()).toEqual([{ user_id: 'u1', started_at: '2026-12-05T09:00:00.000Z' }]);
  });
});
