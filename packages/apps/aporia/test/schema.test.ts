import { describe, expect, it } from 'vitest';
import { META } from '../src/meta';
import { getSettings, setSettings } from '../src/server/settings';
import { openDb, runMigrations } from '@cortex/platform-db';
import { migrations } from '../src/server/migrations';
import { ATLAS_CARDS, ATLAS_EDITORIAL_NOTE, ATLAS_MANIFEST } from '../src/server/seed/atlas.pl';
import { getCardView } from '../src/server/deck';
import { exportJournal, getSessionDetail } from '../src/server/sessions';
import { freshDb } from './helpers';

describe('meta', () => {
  it('is a valid link-phrase app with a reading task', () => {
    expect(META).toMatchObject({ slug: 'aporia', access: 'link-phrase', aiTasks: { reading: { tier: 'reasoning' } } });
  });
});

describe('seed', () => {
  it('publishes the 25 atlas cards and retires the 9 draft-deck cards', () => {
    const db = freshDb();
    const count = (where: string) => db.prepare(`SELECT count(*) FROM card WHERE ${where}`).pluck().get();
    expect(count(`status = 'published'`)).toBe(25);
    expect(count(`status = 'published' AND "group" = 'arcana'`)).toBe(22);
    expect(count(`status = 'published' AND "group" = 'axiom'`)).toBe(3);
    expect(count(`status = 'retired' AND "group" IN ('major','water','air','fire','earth')`)).toBe(9);
    expect(db.prepare(`SELECT count(*) FROM card_text WHERE locale = 'en'`).pluck().get()).toBe(0);
  });
  it('stores arcana-01 with keyword as name, tension as subtitle and its symbol path', () => {
    const db = freshDb();
    const row = db.prepare(`SELECT c.number, c.image_path, t.name, t.subtitle, t.archetype, t.essence, t.author_notes
      FROM card c JOIN card_text t ON t.card_id = c.id AND t.locale = 'pl' WHERE c.id = 'arcana-01'`).get() as Record<string, unknown>;
    expect(row).toMatchObject({ number: 1, image_path: '/apps/aporia/cards/arcana-01.svg', name: 'KONSTRUKCJA', subtitle: 'Porządek i nieprzewidywalność', archetype: 'Architekt' });
    expect(row['essence']).toMatch(/^Nie wszystko, co wymyka się twojej kontroli/);
    expect(row['author_notes']).toMatch(/^Lazarus i Folkman/);
  });
  it('stores an axiom without potential, shadow or move', () => {
    const db = freshDb();
    const row = db.prepare(`SELECT c.number, t.name, t.subtitle, t.potential, t.shadow, t.question, t.move
      FROM card c JOIN card_text t ON t.card_id = c.id AND t.locale = 'pl' WHERE c.id = 'axiom-czas'`).get();
    expect(row).toEqual({
      number: null, name: 'CZAS', subtitle: 'Kwestionuje trwałość', potential: null, shadow: null, move: null,
      question: 'Co w tej sytuacji zmieni się niezależnie od tego, czy podejmiesz jakiekolwiek działanie?',
    });
  });
  it('keeps the retired draft-deck text verbatim', () => {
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
    expect(getSettings(db)).toEqual({ sessionsPerDay: 5, dialogTurns: 8, checkinDays: 3 });
    expect(setSettings(db, { dialogTurns: 20 }).dialogTurns).toBe(20);
    expect(db.prepare(`SELECT value FROM settings WHERE key = 'dialog_turns'`).pluck().get()).toBe(20);
    expect(() => setSettings(db, { dialogTurns: 21 })).toThrow('Dialog turns must be a whole number between 1 and 20.');
    expect(() => setSettings(db, { dialogTurns: 0 })).toThrow('Dialog turns must be a whole number between 1 and 20.');
    expect(() => setSettings(db, { dialogTurns: 2.5 })).toThrow('Dialog turns must be a whole number between 1 and 20.');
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

describe('atlas seed integrity', () => {
  it('has 22 arcana numbered 1–22 without gaps and 3 unnumbered axioms', () => {
    const arcana = ATLAS_CARDS.filter((c) => c.group === 'arcana');
    expect(arcana.map((c) => c.number)).toEqual(Array.from({ length: 22 }, (_, i) => i + 1));
    expect(arcana.map((c) => c.id)).toEqual(Array.from({ length: 22 }, (_, i) => `arcana-${String(i + 1).padStart(2, '0')}`));
    const axioms = ATLAS_CARDS.filter((c) => c.group === 'axiom');
    expect(axioms.map((c) => [c.id, c.number, c.pl.keyword])).toEqual([
      ['axiom-przypadek', null, 'PRZYPADEK'], ['axiom-cielesnosc', null, 'CIELESNOŚĆ'], ['axiom-czas', null, 'CZAS'],
    ]);
    expect(ATLAS_CARDS).toHaveLength(25);
  });
  it('fills every required field', () => {
    const filled = (v: string | null) => typeof v === 'string' && v.trim().length > 0;
    for (const c of ATLAS_CARDS) {
      const { keyword, archetype, tension, essence, question, potential, shadow, move, authorNotes } = c.pl;
      expect([keyword, archetype, tension, essence, question].every(filled), c.id).toBe(true);
      if (c.group === 'arcana') expect([potential, shadow, move, authorNotes].every(filled), c.id).toBe(true);
      else expect([potential, shadow, move, authorNotes], c.id).toEqual([null, null, null, null]);
    }
  });
  it('carries the three manifest principles and the editorial note', () => {
    expect(ATLAS_MANIFEST.map((m) => m.title)).toEqual(['Wewnętrzna sprzeczność potencjału', 'Zjawisko zamiast tożsamości', 'Prawo do nieadekwatności']);
    expect(ATLAS_MANIFEST[2]!.body).toMatch(/^Karta nie musi pasować do sytuacji\./);
    expect(ATLAS_EDITORIAL_NOTE.title).toBe('Nota redakcyjna: odrębność');
  });
});

describe('atlas migration', () => {
  it('keeps a session drawn from the draft deck readable after the deck is retired', () => {
    const db = openDb(':memory:');
    runMigrations(db, migrations.filter((m) => m.id < '0004'));
    db.prepare(`INSERT INTO session (id, user_id, locale, situation, spread_id, status, created_at)
      VALUES ('s1', 'u1', 'pl', 'x', (SELECT id FROM spread LIMIT 1), 'closed', '2026-12-01T09:00:00.000Z')`).run();
    db.prepare(`INSERT INTO session_card (session_id, position_idx, card_id, insight) VALUES ('s1', 0, 'architekt', 'Wgląd')`).run();
    runMigrations(db, migrations);
    expect(db.prepare('SELECT card_id, insight FROM session_card').all()).toEqual([{ card_id: 'architekt', insight: 'Wgląd' }]);
    expect(db.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
    expect(db.prepare(`SELECT status FROM card WHERE id = 'architekt'`).pluck().get()).toBe('retired');
    expect(getCardView(db, 'architekt', 'pl')).toEqual({
      id: 'architekt', group: 'major', number: null, name: 'Architekt', subtitle: 'Konstrukcja', essence: null,
      potential: 'Umiejętność tworzenia struktur, rozwiązywania problemów i przekładania idei na rzeczywistość.',
      shadow: 'Przekonanie, że wszystko da się zaprojektować, zoptymalizować i kontrolować. Budowanie systemów zamiast konfrontowania się z tym, czego nie można zmienić.',
      question: 'Czy rozwiązuję problem, czy tworzę coraz bardziej wyrafinowany sposób, żeby go nie poczuć?',
      move: 'Zidentyfikuj jedną rzecz, której nie da się naprawić kolejną analizą.', imagePath: null,
    });
  });
  it('rejects a card group or status outside the new sets', () => {
    const db = freshDb();
    const insert = (group: string, status: string) => db.prepare(`INSERT INTO card (id, "group", number, status, created_at, updated_at) VALUES ('x', ?, null, ?, 'now', 'now')`).run(group, status);
    expect(() => insert('suit', 'draft')).toThrow(/CHECK/);
    expect(() => insert('arcana', 'gone')).toThrow(/CHECK/);
  });
});

describe('dialog migration', () => {
  const legacyDb = () => {
    const db = openDb(':memory:');
    runMigrations(db, migrations.filter((m) => m.id < '0005'));
    db.prepare(`UPDATE spread SET status = 'published'`).run();
    db.prepare(`INSERT INTO session (id, user_id, locale, situation, spread_id, status, created_at)
      VALUES ('s1', 'u1', 'pl', 'x', (SELECT id FROM spread WHERE slug = 'slepy-punkt'), 'closed', '2026-12-01T09:00:00.000Z')`).run();
    const card = db.prepare(`INSERT INTO session_card (session_id, position_idx, card_id) VALUES ('s1', ?, ?)`);
    card.run(0, 'arcana-01');
    card.run(1, 'arcana-02');
    card.run(2, 'arcana-03');
    const msg = db.prepare(`INSERT INTO message (session_id, position_idx, role, body, created_at) VALUES ('s1', ?, ?, ?, '2026-12-01T09:05:00.000Z')`);
    msg.run(0, 'ai', 'Dawne czytanie?');
    msg.run(0, 'user', 'Dawna odpowiedź.');
    msg.run(2, 'ai', 'Trzecia karta?');
    return db;
  };
  it('marks only the cards that had a reading as revealed, at the session start', () => {
    const db = legacyDb();
    runMigrations(db, migrations);
    expect(db.prepare('SELECT position_idx, rejected, revealed_at FROM session_card ORDER BY position_idx').all()).toEqual([
      { position_idx: 0, rejected: 0, revealed_at: '2026-12-01T09:00:00.000Z' },
      { position_idx: 1, rejected: 0, revealed_at: null },
      { position_idx: 2, rejected: 0, revealed_at: '2026-12-01T09:00:00.000Z' },
    ]);
    expect(db.prepare('SELECT count(*) FROM message').pluck().get()).toBe(3);
    expect(db.prepare('SELECT count(*) FROM dialog_message').pluck().get()).toBe(0);
  });
  it('serves the migrated legacy session through the journal export with its per-card messages', () => {
    const db = legacyDb();
    runMigrations(db, migrations);
    const { sessions } = exportJournal(db, 'u1');
    expect(sessions).toHaveLength(1);
    const s = sessions[0]!;
    expect(s).toMatchObject({ id: 's1', status: 'closed', dialog: [], dialogTurnsUsed: 0 });
    expect(s.cards.map((c) => [c.positionIdx, c.revealedAt, c.messages.map((m) => [m.role, m.body])])).toEqual([
      [0, '2026-12-01T09:00:00.000Z', [['ai', 'Dawne czytanie?'], ['user', 'Dawna odpowiedź.']]],
      [1, null, []],
      [2, '2026-12-01T09:00:00.000Z', [['ai', 'Trzecia karta?']]],
    ]);
    expect(getSessionDetail(db, 'u1', 's1')).toEqual(s);
  });
  it('seeds dialog_turns = 8 and keeps the other settings', () => {
    const db = legacyDb();
    db.prepare(`INSERT INTO settings (key, value) VALUES ('sessions_per_day', 7)`).run();
    runMigrations(db, migrations);
    expect(getSettings(db)).toMatchObject({ sessionsPerDay: 7, dialogTurns: 8 });
    expect(db.prepare(`SELECT value FROM settings WHERE key = 'dialog_turns'`).pluck().get()).toBe(8);
  });
  it('rejects an unknown dialog mode or role and cascades with the session', () => {
    const db = legacyDb();
    runMigrations(db, migrations);
    const insert = (mode: string, role: string) => db.prepare(`INSERT INTO dialog_message (session_id, mode, role, body, created_at) VALUES ('s1', ?, ?, 'b', 'now')`).run(mode, role);
    expect(() => insert('oracle', 'ai')).toThrow(/CHECK/);
    expect(() => insert('self', 'system')).toThrow(/CHECK/);
    insert('self', 'ai');
    db.prepare(`DELETE FROM session WHERE id = 's1'`).run();
    expect(db.prepare('SELECT count(*) FROM dialog_message').pluck().get()).toBe(0);
  });
});
