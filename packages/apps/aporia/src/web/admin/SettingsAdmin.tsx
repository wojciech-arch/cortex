import type { FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '@cortex/platform-ui';
import { api } from '../api';
import { useAporiaT } from '../t';
import { errorText } from '../useLocale';
import { useFlash } from './useFlash';

export function SettingsAdmin() {
  const t = useAporiaT();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['aporia', 'admin', 'settings'], queryFn: api.settings });
  const [saved, flash] = useFlash();
  const save = useMutation({
    mutationFn: api.saveSettings,
    onSuccess: async () => { await qc.invalidateQueries({ queryKey: ['aporia', 'admin', 'settings'] }); flash(); },
  });
  if (q.isError) return <p role="alert" className="text-red-700">{errorText(q.error, t)}</p>;
  if (!q.data) return null;
  // Narrowing of q.data does not survive into the field closure below (TS18048), so bind it.
  const data = q.data;
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    save.mutate({ sessionsPerDay: Number(f.get('sessionsPerDay')), turnsPerCard: Number(f.get('turnsPerCard')), checkinDays: Number(f.get('checkinDays')) });
  }
  const field = (name: 'sessionsPerDay' | 'turnsPerCard' | 'checkinDays', min: number, max: number) => (
    <label className="block text-sm">{t(`admin.${name}`)}
      <input name={name} type="number" min={min} max={max} defaultValue={data[name]} className="mt-1 block w-28 rounded border p-2" />
      <span className="text-xs text-stone-600">{t('admin.range', { min, max })}</span>
    </label>
  );
  return (
    <form onSubmit={submit} className="max-w-sm space-y-3">
      {field('sessionsPerDay', 1, 50)}
      {field('turnsPerCard', 1, 10)}
      {field('checkinDays', 1, 30)}
      {save.isError ? <p role="alert" className="text-red-700">{errorText(save.error, t)}</p> : null}
      {saved ? <p role="status">{t('admin.saved')}</p> : null}
      <Button type="submit" disabled={save.isPending}>{save.isPending ? t('admin.saving') : t('admin.save')}</Button>
    </form>
  );
}
