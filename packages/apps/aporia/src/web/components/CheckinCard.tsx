import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Button } from '@cortex/platform-ui';
import { api, type DueCheckin } from '../api';
import { useAporiaT } from '../t';
import { errorText } from '../useLocale';

export function CheckinCard({ c }: { c: DueCheckin }) {
  const t = useAporiaT();
  const qc = useQueryClient();
  const [note, setNote] = useState('');
  const answer = useMutation({
    mutationFn: (n: string | null) => api.answerCheckin(c.sessionId, c.positionIdx, n),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['aporia', 'home'] }),
  });
  return (
    <li className="rounded-lg border border-ap-accent bg-ap-card p-4">
      <h3 className="text-lg">{t('checkin.title')} — {c.cardName}</h3>
      <p className="text-base"><span className="font-medium">{t('checkin.move')}:</span> {c.move}</p>
      <label className="mt-2 block text-base">{t('checkin.note')}
        <textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={2000} rows={3} className="mt-1 w-full rounded border border-ap-line p-2 text-base" />
      </label>
      {answer.isError ? <p role="alert" className="mt-2 text-base text-ap-alert">{errorText(answer.error, t)}</p> : null}
      <div className="mt-2 flex gap-2">
        <Button onClick={() => answer.mutate(note.trim())} disabled={!note.trim() || answer.isPending}>{t('checkin.save')}</Button>
        <Button variant="secondary" onClick={() => answer.mutate(null)} disabled={answer.isPending}>{t('checkin.dismiss')}</Button>
      </div>
    </li>
  );
}
