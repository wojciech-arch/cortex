import { useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { LOCALES, type Locale } from '@cortex/platform-core';
import { Button } from '@cortex/platform-ui';
import { ApiError } from '@cortex/platform-ui';
import { api, type AdminCard, type CardGroup, type CardSave, type CardStatus, type CardTexts } from '../api';
import { useAporiaT } from '../t';
import { errorText, useLocale } from '../useLocale';
import { AddCardForm } from './AddCardForm';
import { GROUPS, FIELDS, INPUT_CLASS, REQUIRED_STRINGS, SHORT_FIELDS, readTexts } from './cardForm';
import { FIELD_CLASS, FieldWithSource } from './FieldWithSource';
import { SymbolPicker, symbolBackground } from './SymbolPicker';
import { TranslationPicker } from './TranslationPicker';
import { useFlash } from './useFlash';

const STATUS_LABEL = { draft: 'admin.statusDraft', published: 'admin.statusPublished', retired: 'admin.statusRetired' } as const;

/** Past the original target (arcana may be numbered up to 99) a ratio like 23 / 22 would be wrong, so only the count shows. */
const progressText = ({ published, target }: { published: number; target: number }): string => (published > target ? String(published) : `${published} / ${target}`);

function isGroup(v: string): v is CardGroup {
  return (GROUPS as string[]).includes(v);
}

const symbolIdOf = (path: string): string => path.slice(path.lastIndexOf('/') + 1).replace(/\.svg$/, '');

function Editor({ card, main, onSaved, onCancel }: { card: AdminCard; main: Locale; onSaved: (id: string) => void; onCancel: () => void }) {
  const t = useAporiaT();
  const uiLocale = useLocale();
  const qc = useQueryClient();
  const [locale, setLocale] = useState<Locale>(main);
  const isMain = locale === main;
  const source = card.texts[main];
  const [pickedSymbol, setPickedSymbol] = useState<string | null | undefined>(undefined);
  const symbols = useQuery({ queryKey: ['aporia', 'admin', 'card-symbols'], queryFn: api.cardSymbols, staleTime: Infinity, enabled: isMain });
  const symbolPath = pickedSymbol === undefined ? card.imagePath : (symbols.data?.symbols.find((s) => s.id === pickedSymbol)?.path ?? null);
  const refresh = () => qc.invalidateQueries({ queryKey: ['aporia', 'admin', 'cards'] });
  const save = useMutation({
    mutationFn: async (v: { id: string; locale: Locale; texts: CardTexts; meta: Omit<CardSave, 'texts'> | null }) => {
      if (v.meta) await api.saveCard(v.id, { ...v.meta, texts: { [v.locale]: v.texts } });
      else await api.saveCardText(v.id, v.locale, v.texts);
    },
    onSuccess: async (_, v) => { await refresh(); setPickedSymbol(undefined); onSaved(v.id); },
  });
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const num = String(f.get('number') ?? '').trim();
    const group = String(f.get('group'));
    save.mutate({
      id: card.id,
      locale,
      texts: readTexts(f),
      meta: isMain ? { group: isGroup(group) ? group : card.group, number: num === '' ? null : Number(num), ...(pickedSymbol === undefined ? {} : { imageId: pickedSymbol }) } : null,
    });
  }
  return (
    <form onSubmit={submit} className="max-w-2xl space-y-4 rounded-lg border bg-white p-4">
      <TranslationPicker value={locale} locales={LOCALES} main={main} states={card.translations} onChange={(l) => { save.reset(); setLocale(l); }} />
      <p className="text-sm text-stone-600">
        {t('admin.rules.lastChange', {
          date: new Intl.DateTimeFormat(uiLocale, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(card.updatedAt)),
          who: card.updatedByName ?? t('admin.rules.deletedUser'),
        })}
      </p>
      <div className="space-y-2">
        {symbolPath
          ? <img src={symbolPath} alt={symbolIdOf(symbolPath)} className={`h-24 w-24 rounded ${symbolBackground(symbolIdOf(symbolPath))}`} />
          : <p className="text-base text-stone-600">{t('admin.card.noSymbol')}</p>}
        {isMain ? <SymbolPicker symbols={symbols.data?.symbols ?? []} value={pickedSymbol === undefined ? (card.imagePath ? symbolIdOf(card.imagePath) : null) : pickedSymbol} onChange={setPickedSymbol} /> : null}
      </div>
      {isMain ? (
        <div className="flex flex-wrap gap-3">
          <label className="text-base">{t('admin.group')}<select name="group" defaultValue={card.group} className={INPUT_CLASS}>{GROUPS.map((g) => <option key={g} value={g}>{t(`admin.groups.${g}`)}</option>)}</select></label>
          <label className="text-base">{t('admin.number')}<input name="number" type="number" min={1} max={99} defaultValue={card.number ?? ''} className={`${INPUT_CLASS} w-24`} /></label>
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
    mutationFn: (v: { id: string; status: CardStatus }) => api.setCardStatus(v.id, v.status),
    onSettled: () => qc.invalidateQueries({ queryKey: ['aporia', 'admin', 'cards'] }),
  });
  const main = q.data?.mainLanguage ?? 'pl';
  const adding = editingId === '';
  const editing = adding ? null : (q.data?.cards.find((c) => c.id === editingId) ?? null);
  const cards = q.data?.cards ?? [];
  const live = cards.filter((c) => c.status !== 'retired');
  const archived = cards.filter((c) => c.status === 'retired');
  const nameOf = (c: AdminCard) => c.texts[main]?.name || c.texts.pl?.name || c.texts.en?.name || c.id;
  const failureText = (err: unknown): string =>
    err instanceof ApiError && err.code === 'main-incomplete' ? t('admin.card.mainIncomplete') : errorText(err, t);
  const rowButtons = (c: AdminCard) => (
    <>
      <Button variant="secondary" disabled={status.isPending} onClick={() => { status.mutate({ id: c.id, status: c.status === 'published' ? 'draft' : 'published' }); }}>
        {c.status === 'published' ? t('admin.unpublish') : t('admin.publish')}
      </Button>
      <Button variant="secondary" disabled={status.isPending} onClick={() => { status.mutate({ id: c.id, status: 'retired' }); }}>{t('admin.card.archive')}</Button>
    </>
  );
  return (
    <section className="space-y-6">
      {q.data ? (
        <p className="font-medium">
          {t('admin.progress', {
            arcana: progressText(q.data.progress.arcana), axioms: progressText(q.data.progress.axioms),
          })}
        </p>
      ) : null}
      {q.isError ? <p role="alert" className="text-red-700">{errorText(q.error, t)}</p> : null}
      {saved ? <p role="status">{t('admin.saved')}</p> : null}
      {adding ? <AddCardForm onCreated={(card) => { setEditingId(card.id); flash(); }} onCancel={() => { setEditingId(null); }} /> : null}
      {editing && q.data ? <Editor key={editing.id} card={editing} main={main} onSaved={(id) => { setEditingId(id); flash(); }} onCancel={() => { setEditingId(null); }} /> : null}
      {!adding && !editing ? <Button onClick={() => { setEditingId(''); }}>{t('admin.newCard')}</Button> : null}
      {status.isError ? <p role="alert" className="text-red-700">{failureText(status.error)}</p> : null}
      <ul className="space-y-3 md:hidden">
        {live.map((c) => (
          <li key={c.id} className="space-y-2 rounded border bg-white p-3 text-base">
            <button type="button" className="min-h-11 text-left font-medium underline" onClick={() => { setEditingId(c.id); }}>{nameOf(c)}</button>
            <p>{t(`admin.groups.${c.group}`)}{c.number === null ? '' : ` · ${c.number}`} · {t(STATUS_LABEL[c.status])}</p>
            <div className="flex flex-wrap gap-2">{rowButtons(c)}</div>
          </li>
        ))}
      </ul>
      <table className="hidden w-full text-base md:table"><tbody>
        {live.map((c) => (
          <tr key={c.id} className="border-t">
            <td className="py-2"><button type="button" className="min-h-11 underline" onClick={() => { setEditingId(c.id); }}>{nameOf(c)}</button></td>
            <td>{t(`admin.groups.${c.group}`)}</td>
            <td>{Object.keys(c.texts).map((l) => <span key={l} className="mr-1 rounded bg-stone-200 px-1">{l}</span>)}</td>
            <td>{t(STATUS_LABEL[c.status])}</td>
            <td><div className="flex flex-wrap justify-end gap-2">{rowButtons(c)}</div></td>
          </tr>
        ))}
      </tbody></table>
      {archived.length > 0 ? (
        <details className="max-w-2xl rounded border bg-white">
          <summary className="flex min-h-11 cursor-pointer items-center px-3 text-base">{t('admin.card.archived', { n: archived.length })}</summary>
          <ul className="space-y-2 px-3 pb-3">
            {archived.map((c) => (
              <li key={c.id} className="flex flex-col gap-2 sm:flex-row sm:items-center">
                <button type="button" className="min-h-11 flex-1 text-left text-base underline" onClick={() => { setEditingId(c.id); }}>{nameOf(c)}</button>
                <Button type="button" variant="secondary" disabled={status.isPending} onClick={() => { status.mutate({ id: c.id, status: 'published' }); }} className="w-full sm:w-auto">
                  {t('admin.card.restore')}
                </Button>
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </section>
  );
}
