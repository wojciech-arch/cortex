import type { FormEvent } from 'react';
import { LOCALES, isLocale } from '@cortex/platform-core';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { ApiError, Button } from '@cortex/platform-ui';
import { api } from '../api';
import { useAporiaT } from '../t';
import { errorText } from '../useLocale';
import { useFlash } from './useFlash';

const IncompleteItems = z.object({ ids: z.array(z.string()).min(1).max(5), total: z.number().int().min(1) });

export function SettingsAdmin() {
  const t = useAporiaT();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['aporia', 'admin', 'settings'], queryFn: api.settings });
  const [saved, flash] = useFlash();
  const save = useMutation({
    mutationFn: api.saveSettings,
    onSuccess: async () => { await qc.invalidateQueries({ queryKey: ['aporia', 'admin', 'settings'] }); flash(); },
  });
  function saveErrorText(err: unknown): string {
    const details = err instanceof ApiError && err.code === 'main-incomplete' ? IncompleteItems.safeParse(err.body) : null;
    if (!details?.success) return errorText(err, t);
    const { ids, total } = details.data;
    const listed = ids.join(', ');
    return t('admin.mainIncompleteItems', { items: total > ids.length ? t('admin.itemsAndMore', { items: listed, count: total - ids.length }) : listed });
  }
  if (q.isError) return <p role="alert" className="text-red-700">{errorText(q.error, t)}</p>;
  if (!q.data) return null;
  // Narrowing of q.data does not survive into the field closure below (TS18048), so bind it.
  const data = q.data;
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const mainLanguage = f.get('mainLanguage');
    save.mutate({
      sessionsPerDay: Number(f.get('sessionsPerDay')), dialogTurns: Number(f.get('dialogTurns')), checkinDays: Number(f.get('checkinDays')),
      mainLanguage: typeof mainLanguage === 'string' && isLocale(mainLanguage) ? mainLanguage : data.mainLanguage,
    });
  }
  const field = (name: 'sessionsPerDay' | 'dialogTurns' | 'checkinDays', min: number, max: number) => (
    <label className="block text-sm">{t(`admin.${name}`)}
      <input name={name} type="number" min={min} max={max} defaultValue={data[name]} className="mt-1 block min-h-11 w-28 rounded border p-2 text-base" />
      <span className="text-sm text-stone-600">{t('admin.range', { min, max })}</span>
    </label>
  );
  return (
    <form onSubmit={submit} className="max-w-sm space-y-3">
      {field('sessionsPerDay', 1, 50)}
      {field('dialogTurns', 1, 20)}
      {field('checkinDays', 1, 30)}
      <label className="block text-sm">{t('admin.mainLanguage')}
        <select name="mainLanguage" defaultValue={data.mainLanguage} className="mt-1 block min-h-11 w-40 rounded border p-2 text-base">
          {LOCALES.map((l) => <option key={l} value={l}>{t(`languages.${l}`)}</option>)}
        </select>
      </label>
      {save.isError ? <p role="alert" className="text-red-700">{saveErrorText(save.error)}</p> : null}
      {saved ? <p role="status">{t('admin.saved')}</p> : null}
      <Button type="submit" disabled={save.isPending}>{save.isPending ? t('admin.saving') : t('admin.save')}</Button>
    </form>
  );
}
