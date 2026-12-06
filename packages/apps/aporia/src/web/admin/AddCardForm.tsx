import { useId, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '@cortex/platform-ui';
import { api, type AdminCard, type NewCard } from '../api';
import { useAporiaT } from '../t';
import { errorText } from '../useLocale';
import { FIELD_CLASS, FieldWithSource } from './FieldWithSource';
import { FIELDS, INPUT_CLASS, REQUIRED_STRINGS, SHORT_FIELDS, readTexts } from './cardForm';
import { SymbolPicker } from './SymbolPicker';

type NewGroup = NewCard['group'];

function isNewGroup(v: string): v is NewGroup {
  return v === 'arcana' || v === 'axiom';
}

export function AddCardForm({ onCreated, onCancel }: { onCreated: (card: AdminCard) => void; onCancel: () => void }) {
  const t = useAporiaT();
  const qc = useQueryClient();
  const numberId = useId();
  const hintId = useId();
  const [group, setGroup] = useState<NewGroup>('arcana');
  const [imageId, setImageId] = useState<string | null>(null);
  const symbols = useQuery({ queryKey: ['aporia', 'admin', 'card-symbols'], queryFn: api.cardSymbols, staleTime: Infinity });
  const create = useMutation({
    mutationFn: (body: NewCard) => api.createCard(body),
    onSuccess: async (card) => { await qc.invalidateQueries({ queryKey: ['aporia', 'admin', 'cards'] }); onCreated(card); },
  });
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const number = String(f.get('number') ?? '').trim();
    create.mutate({ group, number: group === 'arcana' && number !== '' ? Number(number) : null, texts: readTexts(f), imageId });
  }
  return (
    <form onSubmit={submit} className="max-w-2xl space-y-4 rounded-lg border border-dashed bg-white p-4">
      <div className="flex flex-wrap gap-3">
        <label className="text-base">{t('admin.group')}
          <select value={group} onChange={(e) => { if (isNewGroup(e.target.value)) setGroup(e.target.value); }} className={INPUT_CLASS}>
            <option value="arcana">{t('admin.groups.arcana')}</option>
            <option value="axiom">{t('admin.groups.axiom')}</option>
          </select>
        </label>
        {group === 'arcana' ? (
          <div>
            <label htmlFor={numberId} className="text-base">{t('admin.number')}</label>
            <input id={numberId} name="number" type="number" min={1} max={99} required aria-describedby={hintId} className={`${INPUT_CLASS} w-24`} />
            <p id={hintId} className="text-sm text-stone-600">{t('admin.card.numberHint')}</p>
          </div>
        ) : null}
      </div>
      <fieldset className="space-y-3">
        {FIELDS.map((k) => (
          <FieldWithSource key={k} label={t(`admin.fields.${k}`)}>
            {SHORT_FIELDS.includes(k)
              ? <input name={k} required={REQUIRED_STRINGS.includes(k)} className={FIELD_CLASS} />
              : <textarea name={k} rows={3} required={REQUIRED_STRINGS.includes(k)} className={FIELD_CLASS} />}
          </FieldWithSource>
        ))}
      </fieldset>
      <SymbolPicker symbols={symbols.data?.symbols ?? []} value={imageId} onChange={setImageId} />
      {create.isError ? <p role="alert" className="text-base text-red-700">{errorText(create.error, t)}</p> : null}
      <div className="flex gap-2">
        <Button type="submit" disabled={create.isPending}>{create.isPending ? t('admin.saving') : t('admin.card.add')}</Button>
        <Button type="button" variant="secondary" onClick={onCancel}>{t('admin.card.cancel')}</Button>
      </div>
    </form>
  );
}
