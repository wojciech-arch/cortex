import type { FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { LOCALES, type Locale } from '@cortex/platform-core';
import { Button } from '@cortex/platform-ui';
import { api, type AdminSpread, type SpreadTexts } from '../api';
import { useAporiaT } from '../t';
import { errorText } from '../useLocale';
import { useFlash } from './useFlash';

export function SpreadsAdmin() {
  const t = useAporiaT();
  const qc = useQueryClient();
  const key = ['aporia', 'admin', 'spreads'];
  const q = useQuery({ queryKey: key, queryFn: api.adminSpreads });
  const [saved, flash] = useFlash();
  const refresh = () => qc.invalidateQueries({ queryKey: key });
  const save = useMutation({
    mutationFn: (v: { id: number; locale: Locale; body: SpreadTexts }) => api.saveSpreadTexts(v.id, v.locale, v.body),
    onSuccess: flash,
    onSettled: refresh,
  });
  const status = useMutation({ mutationFn: (v: { id: number; status: AdminSpread['status'] }) => api.setSpreadStatus(v.id, v.status), onSettled: refresh });
  const failure = save.isError ? save.error : status.isError ? status.error : null;

  function submit(s: AdminSpread, locale: Locale) {
    return (e: FormEvent<HTMLFormElement>) => {
      e.preventDefault();
      const f = new FormData(e.currentTarget);
      save.mutate({ id: s.id, locale, body: {
        name: String(f.get('name') ?? ''), purpose: String(f.get('purpose') ?? ''),
        positions: Array.from({ length: s.cardCount }, (_, i) => ({ label: String(f.get(`label${i}`) ?? ''), meaning: String(f.get(`meaning${i}`) ?? '') })),
      } });
    };
  }

  return (
    <section className="space-y-10">
      {q.isError ? <p role="alert" className="text-red-700">{errorText(q.error, t)}</p> : null}
      {failure ? <p role="alert" className="text-red-700">{errorText(failure, t)}</p> : null}
      {saved ? <p role="status">{t('admin.saved')}</p> : null}
      {(q.data?.spreads ?? []).map((s) => (
        <article key={s.id} className="space-y-3">
          <header className="flex items-center gap-3">
            <h2 className="font-serif text-xl">{s.texts.pl?.name ?? s.slug}</h2>
            <span className="text-sm">{t('admin.cardCount', { count: s.cardCount })} · {s.status === 'published' ? t('admin.statusPublished') : t('admin.statusDraft')}</span>
            <Button variant="secondary" disabled={status.isPending} onClick={() => status.mutate({ id: s.id, status: s.status === 'published' ? 'draft' : 'published' })}>
              {s.status === 'published' ? t('admin.unpublish') : t('admin.publish')}
            </Button>
          </header>
          <div className="grid gap-4 md:grid-cols-2">
            {LOCALES.map((l) => (
              <form key={l} onSubmit={submit(s, l)} className="space-y-2 rounded border bg-white p-3">
                <p className="font-semibold uppercase">{l}</p>
                <label className="block text-sm">{t('admin.name')}<input name="name" defaultValue={s.texts[l]?.name ?? ''} className="mt-1 w-full rounded border p-2" /></label>
                <label className="block text-sm">{t('admin.purpose')}<input name="purpose" defaultValue={s.texts[l]?.purpose ?? ''} className="mt-1 w-full rounded border p-2" /></label>
                {Array.from({ length: s.cardCount }, (_, i) => (
                  <div key={i} className="grid grid-cols-2 gap-2">
                    <label className="text-sm">{t('admin.labelN', { n: i + 1 })}<input name={`label${i}`} defaultValue={s.texts[l]?.positions[i]?.label ?? ''} className="mt-1 w-full rounded border p-2" /></label>
                    <label className="text-sm">{t('admin.meaningN', { n: i + 1 })}<input name={`meaning${i}`} defaultValue={s.texts[l]?.positions[i]?.meaning ?? ''} className="mt-1 w-full rounded border p-2" /></label>
                  </div>
                ))}
                <Button type="submit" disabled={save.isPending}>{t('admin.save')}</Button>
              </form>
            ))}
          </div>
        </article>
      ))}
    </section>
  );
}
