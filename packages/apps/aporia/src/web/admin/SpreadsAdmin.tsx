import { useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { LOCALES, type Locale } from '@cortex/platform-core';
import { Button } from '@cortex/platform-ui';
import { api, type AdminSpread, type SpreadTexts } from '../api';
import { useAporiaT } from '../t';
import { errorText } from '../useLocale';
import { FIELD_CLASS, FieldWithSource } from './FieldWithSource';
import { TranslationPicker } from './TranslationPicker';
import { useFlash } from './useFlash';

interface SpreadFormProps { spread: AdminSpread; main: Locale; pending: boolean; onSave: (locale: Locale, body: SpreadTexts) => void }

function SpreadForm({ spread: s, main, pending, onSave }: SpreadFormProps) {
  const t = useAporiaT();
  const [locale, setLocale] = useState<Locale>(main);
  const isMain = locale === main;
  const own = s.texts[locale];
  const source = s.texts[main];
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    onSave(locale, {
      name: String(f.get('name') ?? ''), purpose: String(f.get('purpose') ?? ''),
      positions: Array.from({ length: s.cardCount }, (_, i) => ({ label: String(f.get(`label${i}`) ?? ''), meaning: String(f.get(`meaning${i}`) ?? '') })),
    });
  }
  return (
    <form onSubmit={submit} className="max-w-2xl space-y-3 rounded border bg-white p-3">
      <TranslationPicker value={locale} locales={LOCALES} main={main} states={s.translations} onChange={setLocale} />
      <fieldset key={`${s.id}:${locale}`} className="space-y-3">
        <FieldWithSource label={t('admin.name')} source={isMain ? undefined : source?.name}>
          <input name="name" defaultValue={own?.name ?? ''} required={isMain} className={FIELD_CLASS} />
        </FieldWithSource>
        <FieldWithSource label={t('admin.purpose')} source={isMain ? undefined : source?.purpose}>
          <input name="purpose" defaultValue={own?.purpose ?? ''} className={FIELD_CLASS} />
        </FieldWithSource>
        {Array.from({ length: s.cardCount }, (_, i) => (
          <div key={i} className="space-y-3">
            <FieldWithSource label={t('admin.labelN', { n: i + 1 })} source={isMain ? undefined : source?.positions[i]?.label}>
              <input name={`label${i}`} defaultValue={own?.positions[i]?.label ?? ''} required={isMain} className={FIELD_CLASS} />
            </FieldWithSource>
            <FieldWithSource label={t('admin.meaningN', { n: i + 1 })} source={isMain ? undefined : source?.positions[i]?.meaning}>
              <input name={`meaning${i}`} defaultValue={own?.positions[i]?.meaning ?? ''} required={isMain} className={FIELD_CLASS} />
            </FieldWithSource>
          </div>
        ))}
      </fieldset>
      <Button type="submit" disabled={pending} className="w-full sm:w-auto">{t('admin.save')}</Button>
    </form>
  );
}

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
  const main = q.data?.mainLanguage ?? 'pl';

  return (
    <section className="space-y-10">
      {q.isError ? <p role="alert" className="text-base text-red-700">{errorText(q.error, t)}</p> : null}
      {failure ? <p role="alert" className="text-base text-red-700">{errorText(failure, t)}</p> : null}
      {saved ? <p role="status" className="text-base">{t('admin.saved')}</p> : null}
      {(q.data?.spreads ?? []).map((s) => (
        <article key={s.id} className="space-y-3">
          <header className="flex flex-wrap items-center gap-3">
            <h2 className="font-serif text-xl">{s.texts[main]?.name || s.slug}</h2>
            <span className="text-base">{t('admin.cardCount', { count: s.cardCount })} · {s.status === 'published' ? t('admin.statusPublished') : t('admin.statusDraft')}</span>
            <Button variant="secondary" disabled={status.isPending} onClick={() => status.mutate({ id: s.id, status: s.status === 'published' ? 'draft' : 'published' })}>
              {s.status === 'published' ? t('admin.unpublish') : t('admin.publish')}
            </Button>
          </header>
          <SpreadForm spread={s} main={main} pending={save.isPending} onSave={(locale, body) => save.mutate({ id: s.id, locale, body })} />
        </article>
      ))}
    </section>
  );
}
