import { useEffect, useId, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button, Page } from '@cortex/platform-ui';
import { api, type SessionCard } from '../api';
import { AiText } from '../components/AiText';
import { CardView } from '../components/CardView';
import { DialogRecord, Thread } from '../components/DialogRecord';
import { SignedOut } from '../components/SignedOut';
import { isSignedOut } from '../errors';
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
  const heading = useRef<HTMLHeadingElement>(null);
  const del = useMutation({
    mutationFn: () => api.deleteSession(id),
    onSuccess: async () => {
      qc.removeQueries({ queryKey: key });
      await Promise.all([qc.invalidateQueries({ queryKey: ['aporia', 'journal'] }), qc.invalidateQueries({ queryKey: ['aporia', 'home'] })]);
      nav('/aporia/journal');
    },
  });
  const s = q.data;
  const loaded = s !== undefined;
  useEffect(() => {
    if (loaded) heading.current?.focus();
  }, [loaded]);

  if (isSignedOut(q.error)) return <Page title="APORIA"><SignedOut /></Page>;
  if (!s) {
    return (
      <Page>
        {q.isError ? (
          <>
            <p role="alert" className="mb-4 text-ap-alert">{errorText(q.error, t)}</p>
            <Button variant="secondary" onClick={() => void q.refetch()} disabled={q.isFetching}>{t('home.retry')}</Button>
          </>
        ) : <p aria-busy="true">{t('home.loading')}</p>}
      </Page>
    );
  }
  return (
    <Page>
      <h1 ref={heading} tabIndex={-1} className="text-3xl tracking-wide outline-none">{s.spread.name}</h1>
      {s.status === 'closed' ? <p className="mt-2 text-base font-medium text-ap-muted">{t('session.closed')}</p> : null}
      <figure className="mb-10 mt-4">
        <figcaption className="sr-only">{t('session.situation')}</figcaption>
        <blockquote className="whitespace-pre-wrap border-l-2 border-[color:var(--aporia-accent)] pl-4 text-base italic leading-relaxed">{s.situation}</blockquote>
      </figure>
      {s.cards.map((c, i) => <CardRecord key={c.positionIdx} card={c} number={i + 1} label={s.spread.positions.find((p) => p.idx === c.positionIdx)?.label ?? ''} />)}
      <DialogRecord session={s} className="mb-10" />
      {del.isError ? <p role="alert" className="mb-3 text-ap-alert">{errorText(del.error, t)}</p> : null}
      {!confirming ? (
        <Button variant="danger" onClick={() => setConfirming(true)}>{t('journal.deleteSession')}</Button>
      ) : (
        <div role="group" aria-label={t('journal.deleteSession')} className="space-y-2">
          <p className="text-base">{t('journal.deleteSessionConfirm')}</p>
          <div className="flex gap-2">
            <Button variant="danger" disabled={del.isPending} onClick={() => del.mutate()}>{t('journal.deleteSessionYes')}</Button>
            <Button variant="secondary" disabled={del.isPending} onClick={() => { setConfirming(false); del.reset(); }}>{t('journal.cancel')}</Button>
          </div>
        </div>
      )}
    </Page>
  );
}

/** `number` counts the cards in order: idx may skip a position archived before the session started. */
function CardRecord({ card: c, number, label }: { card: SessionCard; number: number; label: string }) {
  const t = useAporiaT();
  const headingId = useId();
  return (
    <section aria-labelledby={headingId} className="mb-10 space-y-3">
      <h2 id={headingId} className="text-sm font-medium uppercase tracking-[0.2em] text-ap-muted">{t('card.position', { n: number })} · {label}</h2>
      {c.rejected ? (
        <p className="inline-block rounded-full border border-[color:var(--aporia-accent)] px-3 py-1 text-base">{t('journal.rejected')}</p>
      ) : null}
      <CardView card={c.card} />
      {c.messages.length > 0 ? <Thread messages={c.messages} /> : null}
      {c.atlasInsight ? (
        <div className="space-y-2">
          <h3 className="text-sm font-medium uppercase tracking-[0.2em] text-ap-muted">{t('card.atlasInsight')}</h3>
          <AiText text={c.atlasInsight} />
        </div>
      ) : null}
      {c.insight ? <p className="text-base italic">„{c.insight}”</p> : null}
      {c.moveAccepted && c.card.move ? (
        <p className="text-base">{t('checkin.move')}: {c.card.move}{c.checkinNote ? <> — {c.checkinNote}</> : null}</p>
      ) : null}
    </section>
  );
}
