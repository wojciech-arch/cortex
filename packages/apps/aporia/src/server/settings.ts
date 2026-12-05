import type { Db } from '@cortex/platform-db';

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
