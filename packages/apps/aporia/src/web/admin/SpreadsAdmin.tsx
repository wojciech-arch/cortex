import { useId, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { LOCALES, type Locale } from '@cortex/platform-core';
import { ApiError, Button } from '@cortex/platform-ui';
import { api, type AdminSpread, type NewSlot, type NewSpread, type SlotStatus, type SpreadTexts } from '../api';
import { useAporiaT } from '../t';
import { errorText, useLocale } from '../useLocale';
import { AdminDisclosure } from './AdminDisclosure';
import { FIELD_CLASS, FieldWithSource } from './FieldWithSource';
import { TranslationPicker } from './TranslationPicker';
import { useFlash } from './useFlash';

const QUERY_KEY = ['aporia', 'admin', 'spreads'];
const MAX_SLOTS = 10;

const activeIdx = (s: AdminSpread): number[] => s.slots.filter((x) => x.status === 'active').map((x) => x.idx);
const textAt = (texts: SpreadTexts | undefined, idx: number) => texts?.positions.find((p) => p.idx === idx);

interface SpreadFormProps {
  spread: AdminSpread; main: Locale; pending: boolean;
  onSave: (locale: Locale, body: SpreadTexts) => void;
  onSlotStatus: (idx: number, status: SlotStatus) => void;
}

function SpreadForm({ spread: s, main, pending, onSave, onSlotStatus }: SpreadFormProps) {
  const t = useAporiaT();
  const [locale, setLocale] = useState<Locale>(main);
  const isMain = locale === main;
  const own = s.texts[locale];
  const source = s.texts[main];
  const active = activeIdx(s);
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    onSave(locale, {
      name: String(f.get('name') ?? ''), purpose: String(f.get('purpose') ?? ''),
      positions: active.map((idx) => ({ idx, label: String(f.get(`label${idx}`) ?? ''), meaning: String(f.get(`meaning${idx}`) ?? '') })),
    });
  }
  return (
    <form onSubmit={submit} className="space-y-3">
      <TranslationPicker value={locale} locales={LOCALES} main={main} states={s.translations} onChange={setLocale} />
      <fieldset key={locale} className="space-y-3">
        <FieldWithSource label={t('admin.name')} source={isMain ? undefined : source?.name}>
          <input name="name" defaultValue={own?.name ?? ''} required={isMain} maxLength={80} className={FIELD_CLASS} />
        </FieldWithSource>
        <FieldWithSource label={t('admin.purpose')} source={isMain ? undefined : source?.purpose}>
          <input name="purpose" defaultValue={own?.purpose ?? ''} required={isMain} className={FIELD_CLASS} />
        </FieldWithSource>
        {active.map((idx, i) => (
          <div key={idx} role="group" aria-label={t('card.position', { n: i + 1 })} className="space-y-3 border-t pt-3">
            <FieldWithSource label={t('admin.labelN', { n: i + 1 })} source={isMain ? undefined : textAt(source, idx)?.label}>
              <input name={`label${idx}`} defaultValue={textAt(own, idx)?.label ?? ''} required={isMain} maxLength={80} className={FIELD_CLASS} />
            </FieldWithSource>
            <FieldWithSource label={t('admin.meaningN', { n: i + 1 })} source={isMain ? undefined : textAt(source, idx)?.meaning}>
              <input name={`meaning${idx}`} defaultValue={textAt(own, idx)?.meaning ?? ''} required={isMain} className={FIELD_CLASS} />
            </FieldWithSource>
            <Button type="button" variant="secondary" disabled={pending} onClick={() => { onSlotStatus(idx, 'archived'); }} className="w-full sm:w-auto">
              {t('admin.spread.archiveSlot')}
            </Button>
          </div>
        ))}
      </fieldset>
      <Button type="submit" disabled={pending} className="w-full sm:w-auto">{t('admin.save')}</Button>
    </form>
  );
}

function AddSlotForm({ pending, onAdd }: { pending: boolean; onAdd: (slot: NewSlot) => void }) {
  const t = useAporiaT();
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    onAdd({ label: String(f.get('label') ?? ''), meaning: String(f.get('meaning') ?? '') });
  }
  return (
    <form onSubmit={submit} aria-label={t('admin.spread.addSlot')} className="max-w-2xl space-y-3 rounded border border-dashed bg-white p-3">
      <FieldWithSource label={t('admin.label')}>
        <input name="label" required maxLength={80} className={FIELD_CLASS} />
      </FieldWithSource>
      <FieldWithSource label={t('admin.meaning')}>
        <input name="meaning" required className={FIELD_CLASS} />
      </FieldWithSource>
      <Button type="submit" variant="secondary" disabled={pending} className="w-full sm:w-auto">{t('admin.spread.addSlot')}</Button>
    </form>
  );
}

function ArchivedList({ summary, items, pending, onRestore }: {
  summary: string; items: { key: number; label: string }[]; pending: boolean; onRestore: (key: number) => void;
}) {
  const t = useAporiaT();
  return (
    <AdminDisclosure title={summary}>
      <ul className="space-y-2">
        {items.map((item) => (
          <li key={item.key} className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <span className="flex-1 text-base">{item.label}</span>
            <Button type="button" variant="secondary" disabled={pending} onClick={() => { onRestore(item.key); }} className="w-full sm:w-auto">
              {t('admin.spread.restore')}
            </Button>
          </li>
        ))}
      </ul>
    </AdminDisclosure>
  );
}

function AddSpreadForm() {
  const t = useAporiaT();
  const qc = useQueryClient();
  const headingId = useId();
  const [fresh, setFresh] = useState(0);
  const [added, flash] = useFlash();
  const create = useMutation({
    mutationFn: (body: NewSpread) => api.createSpread(body),
    onSuccess: async () => { await qc.invalidateQueries({ queryKey: QUERY_KEY }); setFresh((n) => n + 1); flash(); },
  });
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    create.mutate({
      name: String(f.get('name') ?? ''), purpose: String(f.get('purpose') ?? ''),
      positions: [{ label: String(f.get('label') ?? ''), meaning: String(f.get('meaning') ?? '') }],
    });
  }
  return (
    <AdminDisclosure title={t('admin.spread.newTitle')} titleId={headingId}>
      <form key={fresh} onSubmit={submit} aria-labelledby={headingId} className="space-y-3">
        <FieldWithSource label={t('admin.name')}><input name="name" required maxLength={80} className={FIELD_CLASS} /></FieldWithSource>
        <FieldWithSource label={t('admin.purpose')}><input name="purpose" required className={FIELD_CLASS} /></FieldWithSource>
        <FieldWithSource label={t('admin.labelN', { n: 1 })}><input name="label" required maxLength={80} className={FIELD_CLASS} /></FieldWithSource>
        <FieldWithSource label={t('admin.meaningN', { n: 1 })}><input name="meaning" required className={FIELD_CLASS} /></FieldWithSource>
        {create.isError ? <p role="alert" className="text-base text-red-700">{errorText(create.error, t)}</p> : null}
        {added ? <p role="status" className="text-base">{t('admin.spread.added')}</p> : null}
        <Button type="submit" disabled={create.isPending} className="w-full sm:w-auto">{t('admin.spread.add')}</Button>
      </form>
    </AdminDisclosure>
  );
}

export function SpreadsAdmin() {
  const t = useAporiaT();
  const uiLocale = useLocale();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: QUERY_KEY, queryFn: api.adminSpreads });
  const [saved, flash] = useFlash();
  const [failure, setFailure] = useState<unknown>(null);
  const handlers = {
    onMutate: () => { setFailure(null); },
    onError: (err: Error) => { setFailure(err); },
    onSettled: () => qc.invalidateQueries({ queryKey: QUERY_KEY }),
  };
  const save = useMutation({
    mutationFn: (v: { id: number; locale: Locale; body: SpreadTexts }) => api.saveSpreadTexts(v.id, v.locale, v.body),
    ...handlers, onSuccess: flash,
  });
  const status = useMutation({ mutationFn: (v: { id: number; status: AdminSpread['status'] }) => api.setSpreadStatus(v.id, v.status), ...handlers });
  const slot = useMutation({ mutationFn: (v: { id: number; idx: number; status: SlotStatus }) => api.setSlotStatus(v.id, v.idx, v.status), ...handlers });
  const addSlot = useMutation({ mutationFn: (v: { id: number; slot: NewSlot }) => api.addSlot(v.id, v.slot), ...handlers });
  const pending = save.isPending || status.isPending || slot.isPending || addSlot.isPending;
  const main = q.data?.mainLanguage ?? 'pl';
  const spreads = q.data?.spreads ?? [];
  const live = spreads.filter((s) => s.status !== 'archived');
  const archived = spreads.filter((s) => s.status === 'archived');
  const failureText = (err: unknown): string =>
    err instanceof ApiError && err.code === 'main-incomplete' ? t('admin.spread.mainIncomplete') : errorText(err, t);
  const nameOf = (s: AdminSpread): string => s.texts[main]?.name || s.slug;
  const slotLabel = (s: AdminSpread, idx: number): string =>
    textAt(s.texts[main], idx)?.label || LOCALES.map((l) => textAt(s.texts[l], idx)?.label).find(Boolean) || `#${idx + 1}`;

  return (
    <section className="max-w-2xl space-y-4">
      {q.isError ? <p role="alert" className="text-base text-red-700">{errorText(q.error, t)}</p> : null}
      {failure ? <p role="alert" className="text-base text-red-700">{failureText(failure)}</p> : null}
      {saved ? <p role="status" className="text-base">{t('admin.saved')}</p> : null}
      {live.length > 0 ? (
        <ul className="space-y-2">
          {live.map((s) => {
            const archivedSlots = s.slots.filter((x) => x.status === 'archived');
            return (
              <li key={s.id}>
                <AdminDisclosure title={nameOf(s)} description={`${t('admin.cardCount', { count: s.cardCount })} · ${s.status === 'published' ? t('admin.statusPublished') : t('admin.statusDraft')}`}>
                  <div className="flex flex-wrap gap-2">
                    <Button variant="secondary" disabled={pending} onClick={() => { status.mutate({ id: s.id, status: s.status === 'published' ? 'draft' : 'published' }); }}>
                      {s.status === 'published' ? t('admin.unpublish') : t('admin.publish')}
                    </Button>
                    <Button variant="secondary" disabled={pending} onClick={() => { status.mutate({ id: s.id, status: 'archived' }); }}>{t('admin.spread.archiveSpread')}</Button>
                  </div>
                  {s.updatedAt ? (
                    <p className="text-sm text-stone-600">
                      {t('admin.rules.lastChange', {
                        date: new Intl.DateTimeFormat(uiLocale, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(s.updatedAt)),
                        who: s.updatedByName ?? t('admin.rules.deletedUser'),
                      })}
                    </p>
                  ) : null}
                  <SpreadForm spread={s} main={main} pending={pending}
                    onSave={(locale, body) => { save.mutate({ id: s.id, locale, body }); }}
                    onSlotStatus={(idx, next) => { slot.mutate({ id: s.id, idx, status: next }); }} />
                  {archivedSlots.length > 0 ? (
                    <ArchivedList summary={t('admin.spread.archivedSlots', { n: archivedSlots.length })} pending={pending}
                      items={archivedSlots.map((x) => ({ key: x.idx, label: slotLabel(s, x.idx) }))}
                      onRestore={(idx) => { slot.mutate({ id: s.id, idx, status: 'active' }); }} />
                  ) : null}
                  {activeIdx(s).length < MAX_SLOTS ? <AddSlotForm key={s.slots.length} pending={pending} onAdd={(v) => { addSlot.mutate({ id: s.id, slot: v }); }} /> : null}
                </AdminDisclosure>
              </li>
            );
          })}
        </ul>
      ) : null}
      <AddSpreadForm />
      {archived.length > 0 ? (
        <ArchivedList summary={t('admin.spread.archived', { n: archived.length })} pending={pending}
          items={archived.map((s) => ({ key: s.id, label: nameOf(s) }))}
          onRestore={(id) => { status.mutate({ id, status: 'draft' }); }} />
      ) : null}
    </section>
  );
}
