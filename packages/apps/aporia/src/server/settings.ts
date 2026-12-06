import { isLocale, type Locale } from '@cortex/platform-core';
import type { Db } from '@cortex/platform-db';
import { TranslationError, incompleteInLanguage } from './translations';

export interface Settings { sessionsPerDay: number; dialogTurns: number; checkinDays: number }

export class SettingsError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SettingsError';
  }
}

const DEFAULTS: Settings = { sessionsPerDay: 5, dialogTurns: 8, checkinDays: 3 };
const KEYS: Record<keyof Settings, string> = { sessionsPerDay: 'sessions_per_day', dialogTurns: 'dialog_turns', checkinDays: 'checkin_days' };

export function getSettings(db: Db): Settings {
  const rows = db.prepare('SELECT key, value FROM settings').all() as { key: string; value: number }[];
  const map = new Map(rows.map((r) => [r.key, r.value]));
  return {
    sessionsPerDay: map.get(KEYS.sessionsPerDay) ?? DEFAULTS.sessionsPerDay,
    dialogTurns: map.get(KEYS.dialogTurns) ?? DEFAULTS.dialogTurns,
    checkinDays: map.get(KEYS.checkinDays) ?? DEFAULTS.checkinDays,
  };
}

export function setSettings(db: Db, patch: Partial<Settings>): Settings {
  const next = { ...getSettings(db), ...patch };
  if (!Number.isInteger(next.sessionsPerDay) || next.sessionsPerDay < 1 || next.sessionsPerDay > 50) throw new SettingsError('Sessions per day must be a whole number between 1 and 50.');
  if (!Number.isInteger(next.dialogTurns) || next.dialogTurns < 1 || next.dialogTurns > 20) throw new SettingsError('Dialog turns must be a whole number between 1 and 20.');
  if (!Number.isInteger(next.checkinDays) || next.checkinDays < 1 || next.checkinDays > 30) throw new SettingsError('Check-in delay must be a whole number of days between 1 and 30.');
  const upsert = db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value');
  for (const k of Object.keys(KEYS) as (keyof Settings)[]) upsert.run(KEYS[k], next[k]);
  return next;
}

const MAIN_LANGUAGE_KEY = 'main_language';
const DEFAULT_MAIN_LANGUAGE: Locale = 'pl';
const LISTED_IDS = 5;

/** The language content is authored in, which every other language falls back to field by field. */
export function getMainLanguage(db: Db): Locale {
  const v = db.prepare('SELECT value FROM settings_text WHERE key = ?').pluck().get(MAIN_LANGUAGE_KEY);
  return typeof v === 'string' && isLocale(v) ? v : DEFAULT_MAIN_LANGUAGE;
}

/** Refuses a language that any published card or spread, or any rule, is incomplete in: it would become the fallback. */
export function setMainLanguage(db: Db, locale: Locale): void {
  if (!isLocale(locale)) throw new SettingsError(`Main language must be one of the UI languages, not "${String(locale)}".`);
  if (locale === getMainLanguage(db)) return;
  const incomplete = incompleteInLanguage(db, locale);
  if (incomplete.length > 0) {
    const ids = incomplete.slice(0, LISTED_IDS);
    const more = incomplete.length > LISTED_IDS ? ` and ${incomplete.length - LISTED_IDS} more` : '';
    throw new TranslationError('main-incomplete',
      `Complete the "${locale}" text of ${ids.join(', ')}${more} before making it the main language: every published card and spread, and every rule, must be complete in it.`,
      ids, incomplete.length);
  }
  db.prepare('INSERT INTO settings_text (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value').run(MAIN_LANGUAGE_KEY, locale);
}
