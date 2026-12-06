import { useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { LOCALES, type Locale } from '@cortex/platform-core';
import { Button } from '@cortex/platform-ui';
import { api, type AdminCard, type CardGroup, type CardSave, type CardTexts } from '../api';
import { useAporiaT } from '../t';
import { errorText } from '../useLocale';
import { FIELD_CLASS, FieldWithSource } from './FieldWithSource';
import { TranslationPicker } from './TranslationPicker';
import { useFlash } from './useFlash';

const GROUPS: CardGroup[] = ['arcana', 'axiom', 'major', 'water', 'air', 'fire', 'earth'];
const FIELDS: (keyof CardTexts)[] = ['name', 'subtitle', 'archetype', 'essence', 'potential', 'shadow', 'question', 'move', 'authorNotes'];
const SHORT_FIELDS: (keyof CardTexts)[] = ['name', 'subtitle', 'archetype'];
const REQUIRED_STRINGS: (keyof CardTexts)[] = ['name', 'subtitle', 'question'];
const empty = (): AdminCard => ({ id: '', group: 'arcana', number: null, status: 'draft', texts: {}, translations: { pl: 'missing', en: 'missing' } });
const STATUS_LABEL = { draft: 'admin.statusDraft', published: 'admin.statusPublished', retired: 'admin.statusRetired' } as const;
const INPUT_CLASS = 'mt-1 block min-h-11 rounded border p-2 text-base';

function readTexts(f: FormData): CardTexts {
  const value = (k: keyof CardTexts) => String(f.get(k) ?? '').trim();
  const optional = (k: keyof CardTexts) => value(k) || null;
  return {
    name: value('name'), subtitle: value('subtitle'), archetype: optional('archetype'), essence: optional('essence'),
    potential: optional('potential'), shadow: optional('shadow'), question: value('question'), move: optional('move'), authorNotes: optional('authorNotes'),
  };
}

function isGroup(v: string): v is CardGroup {
  return (GROUPS as string[]).includes(v);
}

function Editor({ card, main, onSaved, onCancel }: { card: AdminCard; main: Locale; onSaved: (id: string) => void; onCancel: () => void }) {
  const t = useAporiaT();
  const qc = useQueryClient();
  const isNew = card.id === '';
  const [locale, setLocale] = useState<Locale>(main);
  const isMain = locale === main;
  const source = card.texts[main];
  const refresh = () => qc.invalidateQueries({ queryKey: ['aporia', 'admin', 'cards'] });
  const save = useMutation({
    mutationFn: async (v: { id: string; locale: Locale; texts: CardTexts; meta: Omit<CardSave, 'texts'> | null }) => {
      if (v.meta) await api.saveCard(v.id, { ...v.meta, texts: { [v.locale]: v.texts } });
      else await api.saveCardText(v.id, v.locale, v.texts);
    },
    onSuccess: async (_, v) => { await refresh(); onSaved(v.id); },
  });
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const num = String(f.get('number') ?? '').trim();
    const group = String(f.get('group'));
    save.mutate({
      id: isNew ? String(f.get('id') ?? '') : card.id,
      locale,
      texts: readTexts(f),
      meta: isMain ? { group: isGroup(group) ? group : card.group, number: num === '' ? null : Number(num) } : null,
    });
  }
  return (
    <form onSubmit={submit} className="max-w-2xl space-y-4 rounded-lg border bg-white p-4">
      {isNew ? null : <TranslationPicker value={locale} locales={LOCALES} main={main} states={card.translations} onChange={(l) => { save.reset(); setLocale(l); }} />}
      {isMain ? (
        <div className="flex flex-wrap gap-3">
          <label className="text-base">{t('admin.id')}<input name="id" defaultValue={card.id} disabled={!isNew} required pattern="[a-z][a-z0-9-]{1,40}" className={INPUT_CLASS} /></label>
          <label className="text-base">{t('admin.group')}<select name="group" defaultValue={card.group} className={INPUT_CLASS}>{GROUPS.map((g) => <option key={g} value={g}>{t(`admin.groups.${g}`)}</option>)}</select></label>
          <label className="text-base">{t('admin.number')}<input name="number" type="number" min={0} max={22} defaultValue={card.number ?? ''} className={`${INPUT_CLASS} w-24`} /></label>
        </div>
      ) : null}
      <fieldset key={`${card.id}:${locale}`} className="space-y-3">
        {FIELDS.map((k) => (
          <FieldWithSource key={k} label={t(`admin.fields.${k}`)} source={isMain ? undefined : source?.[k]}>
            {SHORT_FIELDS.includes(k)
              ? <input name={k} defaultValue={card.texts[locale]?.[k] ?? ''} required={isMain && REQUIRED_STRINGS.includes(k)} className={FIELD_CLASS} />
              : <textarea name={k} defaultValue={card.texts[locale]?.[k] ?? ''} rows={3} className={FIELD_CLASS} />}
          </FieldWithSource>
        ))}
      </fieldset>
      {save.isError ? <p role="alert" className="text-base text-red-700">{errorText(save.error, t)}</p> : null}
      <div className="flex gap-2">
        <Button type="submit" disabled={save.isPending}>{save.isPending ? t('admin.saving') : t('admin.save')}</Button>
        <Button type="button" variant="secondary" onClick={onCancel}>{t('journal.cancel')}</Button>
      </div>
    </form>
  );
}

export function CardsAdmin() {
  const t = useAporiaT();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['aporia', 'admin', 'cards'], queryFn: api.adminCards });
  const [editingId, setEditingId] = useState<string | null>(null);
  const [saved, flash] = useFlash();
  const status = useMutation({
    mutationFn: (v: { id: string; status: 'draft' | 'published' }) => api.setCardStatus(v.id, v.status),
    onSettled: () => qc.invalidateQueries({ queryKey: ['aporia', 'admin', 'cards'] }),
  });
  const main = q.data?.mainLanguage ?? 'pl';
  const editing = editingId === '' ? empty() : (q.data?.cards.find((c) => c.id === editingId) ?? null);
  return (
    <section className="space-y-6">
      {q.data ? (
        <p className="font-medium">
          {t('admin.progress', {
            arcana: q.data.progress.arcana.published, arcanaTarget: q.data.progress.arcana.target,
            axioms: q.data.progress.axioms.published, axiomsTarget: q.data.progress.axioms.target,
          })}
        </p>
      ) : null}
      {q.isError ? <p role="alert" className="text-red-700">{errorText(q.error, t)}</p> : null}
      {saved ? <p role="status">{t('admin.saved')}</p> : null}
      {editing && q.data
        ? <Editor key={editing.id} card={editing} main={main} onSaved={(id) => { setEditingId(id); flash(); }} onCancel={() => setEditingId(null)} />
        : <Button onClick={() => setEditingId('')}>{t('admin.newCard')}</Button>}
      {status.isError ? <p role="alert" className="text-red-700">{errorText(status.error, t)}</p> : null}
      <table className="w-full text-sm"><tbody>
        {(q.data?.cards ?? []).map((c) => (
          <tr key={c.id} className="border-t">
            <td className="py-2"><button type="button" className="underline" onClick={() => setEditingId(c.id)}>{c.texts[main]?.name || c.texts.pl?.name || c.texts.en?.name || c.id}</button></td>
            <td>{t(`admin.groups.${c.group}`)}</td>
            <td>{Object.keys(c.texts).map((l) => <span key={l} className="mr-1 rounded bg-stone-200 px-1">{l}</span>)}</td>
            <td>{t(STATUS_LABEL[c.status])}</td>
            <td className="text-right">
              {c.status === 'retired' ? null : (
                <Button variant="secondary" disabled={status.isPending} onClick={() => status.mutate({ id: c.id, status: c.status === 'published' ? 'draft' : 'published' })}>
                  {c.status === 'published' ? t('admin.unpublish') : t('admin.publish')}
                </Button>
              )}
            </td>
          </tr>
        ))}
      </tbody></table>
    </section>
  );
}
