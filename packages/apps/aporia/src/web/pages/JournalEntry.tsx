import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button, Page } from '@cortex/platform-ui';
import { api } from '../api';
import { AiText } from '../components/AiText';
import { CardView } from '../components/CardView';
import { useAporiaT } from '../t';
import { errorText } from '../useLocale';

export function JournalEntry() {
  const { id = '' } = useParams();
  const t = useAporiaT();
  const nav = useNavigate();
  const qc = useQueryClient();
  const key = ['aporia', 'session', id];
  const q = useQuery({ queryKey: key, queryFn: () => api.session(id), retry: false });
  const [confirming, setConfirming] = useState(false);
  const del = useMutation({
    mutationFn: () => api.deleteSession(id),
    onSuccess: async () => {
      qc.removeQueries({ queryKey: key });
      await Promise.all([qc.invalidateQueries({ queryKey: ['aporia', 'journal'] }), qc.invalidateQueries({ queryKey: ['aporia', 'home'] })]);
      nav('/aporia/journal');
    },
  });
  const s = q.data;
  if (!s) {
    return (
      <Page>
        {q.isError ? (
          <>
            <p role="alert" className="mb-4 text-red-700">{errorText(q.error, t)}</p>
            <Button variant="secondary" onClick={() => void q.refetch()} disabled={q.isFetching}>{t('home.retry')}</Button>
          </>
        ) : <p aria-busy="true">{t('home.loading')}</p>}
      </Page>
    );
  }
  return (
    <Page title={s.spread.name}>
      <p className="mb-6 whitespace-pre-wrap font-serif">{s.situation}</p>
      {s.cards.map((c) => (
        <section key={c.positionIdx} className="mb-8 space-y-3">
          <h2 className="text-sm text-stone-600">{s.spread.positions[c.positionIdx]?.label}</h2>
          <CardView card={c.card} />
          <ol className="space-y-2">{c.messages.map((m, i) => <li key={i} className={m.role === 'ai' ? 'font-serif' : 'border-l-2 pl-3 text-stone-700'}><span className="sr-only">{m.role === 'ai' ? t('dialog.guide') : t('dialog.you')}: </span>{m.role === 'ai' ? <AiText text={m.body} /> : m.body}</li>)}</ol>
          {c.insight ? <p className="italic">„{c.insight}”</p> : null}
          {c.moveAccepted ? <p className="text-sm">{t('checkin.move')}: {c.card.move}{c.checkinNote ? <> — {c.checkinNote}</> : null}</p> : null}
        </section>
      ))}
      {del.isError ? <p role="alert" className="mb-3 text-red-700">{errorText(del.error, t)}</p> : null}
      {!confirming ? (
        <Button variant="danger" onClick={() => setConfirming(true)}>{t('journal.deleteSession')}</Button>
      ) : (
        <div role="group" aria-label={t('journal.deleteSession')} className="space-y-2">
          <p>{t('journal.deleteSessionConfirm')}</p>
          <div className="flex gap-2">
            <Button variant="danger" disabled={del.isPending} onClick={() => del.mutate()}>{t('journal.deleteSessionYes')}</Button>
            <Button variant="secondary" disabled={del.isPending} onClick={() => { setConfirming(false); del.reset(); }}>{t('journal.cancel')}</Button>
          </div>
        </div>
      )}
    </Page>
  );
}
