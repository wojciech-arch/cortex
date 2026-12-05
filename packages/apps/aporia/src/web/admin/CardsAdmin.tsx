import { useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { LOCALES, type Locale } from '@cortex/platform-core';
import { Button } from '@cortex/platform-ui';
import { api, type AdminCard, type CardGroup, type CardTexts } from '../api';
import { useAporiaT } from '../t';
import { errorText } from '../useLocale';
import { useFlash } from './useFlash';

const GROUPS: CardGroup[] = ['arcana', 'axiom', 'major', 'water', 'air', 'fire', 'earth'];
const FIELDS: (keyof CardTexts)[] = ['name', 'subtitle', 'archetype', 'essence', 'potential', 'shadow', 'question', 'move', 'authorNotes'];
const SHORT_FIELDS: (keyof CardTexts)[] = ['name', 'subtitle', 'archetype'];
const empty = (): AdminCard => ({ id: '', group: 'arcana', number: null, status: 'draft', texts: {} });
const STATUS_LABEL = { draft: 'admin.statusDraft', published: 'admin.statusPublished', retired: 'admin.statusRetired' } as const;

function readTexts(f: FormData, l: Locale): CardTexts | 'empty' | 'partial' {
  const value = (k: keyof CardTexts) => String(f.get(`${l}.${k}`) ?? '').trim();
  const optional = (k: keyof CardTexts) => value(k) || null;
  if (FIELDS.every((k) => value(k) === '')) return 'empty';
  if (!value('name') || !value('subtitle') || !value('question')) return 'partial';
  return {
    name: value('name'), subtitle: value('subtitle'), archetype: optional('archetype'), essence: optional('essence'),
    potential: optional('potential'), shadow: optional('shadow'), question: value('question'), move: optional('move'), authorNotes: optional('authorNotes'),
  };
}

function isGroup(v: string): v is CardGroup {
  return (GROUPS as string[]).includes(v);
}

function Editor({ card, onSaved, onCancel }: { card: AdminCard; onSaved: () => void; onCancel: () => void }) {
  const t = useAporiaT();
  const qc = useQueryClient();
  const isNew = card.id === '';
  const [partial, setPartial] = useState<Locale | null>(null);
  const save = useMutation({
    mutationFn: (v: { id: string; body: Omit<AdminCard, 'id' | 'status'> }) => api.saveCard(v.id, v.body),
    onSuccess: async () => { await qc.invalidateQueries({ queryKey: ['aporia', 'admin', 'cards'] }); onSaved(); },
  });
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const texts: Partial<Record<Locale, CardTexts>> = {};
    for (const l of LOCALES) {
      const entry = readTexts(f, l);
      if (entry === 'empty') continue;
      if (entry === 'partial') { setPartial(l); return; }
      texts[l] = entry;
    }
    setPartial(null);
    const num = String(f.get('number') ?? '').trim();
    const group = String(f.get('group'));
    save.mutate({
      id: isNew ? String(f.get('id') ?? '') : card.id,
      body: { group: isGroup(group) ? group : card.group, number: num === '' ? null : Number(num), texts },
    });
  }
  return (
    <form onSubmit={submit} className="space-y-4 rounded-lg border bg-white p-4">
      <div className="flex flex-wrap gap-3">
        <label className="text-sm">{t('admin.id')}<input name="id" defaultValue={card.id} disabled={!isNew} required pattern="[a-z][a-z0-9-]{1,40}" className="mt-1 block rounded border p-2" /></label>
        <label className="text-sm">{t('admin.group')}<select name="group" defaultValue={card.group} className="mt-1 block rounded border p-2">{GROUPS.map((g) => <option key={g} value={g}>{t(`admin.groups.${g}`)}</option>)}</select></label>
        <label className="text-sm">{t('admin.number')}<input name="number" type="number" min={0} max={22} defaultValue={card.number ?? ''} className="mt-1 block w-24 rounded border p-2" /></label>
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        {LOCALES.map((l) => (
          <fieldset key={l} className="space-y-2">
            <legend className="font-semibold uppercase">{l}</legend>
            {FIELDS.map((k) => (
              <label key={k} className="block text-sm">{t(`admin.fields.${k}`)}
                {SHORT_FIELDS.includes(k)
                  ? <input name={`${l}.${k}`} defaultValue={card.texts[l]?.[k] ?? ''} className="mt-1 w-full rounded border p-2" />
                  : <textarea name={`${l}.${k}`} defaultValue={card.texts[l]?.[k] ?? ''} rows={3} className="mt-1 w-full rounded border p-2" />}
              </label>
            ))}
          </fieldset>
        ))}
      </div>
      {partial ? <p role="alert" className="text-red-700">{t('admin.allOrNone', { locale: partial })}</p> : null}
      {save.isError ? <p role="alert" className="text-red-700">{errorText(save.error, t)}</p> : null}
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
  const [editing, setEditing] = useState<AdminCard | null>(null);
  const [saved, flash] = useFlash();
  const status = useMutation({
    mutationFn: (v: { id: string; status: 'draft' | 'published' }) => api.setCardStatus(v.id, v.status),
    onSettled: () => qc.invalidateQueries({ queryKey: ['aporia', 'admin', 'cards'] }),
  });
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
      {editing
        ? <Editor key={editing.id} card={editing} onSaved={() => { setEditing(null); flash(); }} onCancel={() => setEditing(null)} />
        : <Button onClick={() => setEditing(empty())}>{t('admin.newCard')}</Button>}
      {status.isError ? <p role="alert" className="text-red-700">{errorText(status.error, t)}</p> : null}
      <table className="w-full text-sm"><tbody>
        {(q.data?.cards ?? []).map((c) => (
          <tr key={c.id} className="border-t">
            <td className="py-2"><button type="button" className="underline" onClick={() => setEditing(c)}>{c.texts.pl?.name ?? c.texts.en?.name ?? c.id}</button></td>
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
