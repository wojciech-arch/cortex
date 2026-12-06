import { useEffect, useId, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button, Page } from '@cortex/platform-ui';
import { api, type DialogMessage, type DialogMode, type Message, type SessionCard, type SessionDetail } from '../api';
import { AiText } from '../components/AiText';
import { CardView } from '../components/CardView';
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
      <figure className="mb-10 mt-4">
        <figcaption className="sr-only">{t('session.situation')}</figcaption>
        <blockquote className="whitespace-pre-wrap border-l-2 border-[color:var(--aporia-accent)] pl-4 text-base italic leading-relaxed">{s.situation}</blockquote>
      </figure>
      {s.cards.map((c, i) => <CardRecord key={c.positionIdx} card={c} number={i + 1} label={s.spread.positions.find((p) => p.idx === c.positionIdx)?.label ?? ''} />)}
      <DialogRecord session={s} />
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

/** Consecutive messages in the same mode form one group: the server stores no switch markers, only each turn's mode. */
function byMode(dialog: readonly DialogMessage[]): { mode: DialogMode; messages: DialogMessage[] }[] {
  const groups: { mode: DialogMode; messages: DialogMessage[] }[] = [];
  for (const m of dialog) {
    const last = groups.at(-1);
    if (last && last.mode === m.mode) last.messages.push(m);
    else groups.push({ mode: m.mode, messages: [m] });
  }
  return groups;
}

function DialogRecord({ session }: { session: SessionDetail }) {
  const t = useAporiaT();
  const titleId = useId();
  if (session.dialog.length === 0) return null;
  return (
    <section aria-labelledby={titleId} className="mb-10 space-y-6">
      <h2 id={titleId} className="text-2xl font-medium tracking-wide">{t('dialog.title')}</h2>
      {byMode(session.dialog).map((g, i) => (
        <div key={i} className="space-y-3">
          <h3 className="text-sm font-medium uppercase tracking-[0.2em] text-ap-muted">{t(`dialog.mode.${g.mode}.label`)}</h3>
          <Thread messages={g.messages} />
        </div>
      ))}
    </section>
  );
}

function Thread({ messages }: { messages: readonly Pick<Message, 'role' | 'body'>[] }) {
  const t = useAporiaT();
  return (
    <ol className="space-y-3">
      {messages.map((m, i) => (
        <li key={i} className={m.role === 'ai' ? 'text-base' : 'whitespace-pre-wrap border-l-2 border-ap-line pl-3 text-base text-ap-muted'}>
          <span className="sr-only">{m.role === 'ai' ? t('dialog.guide') : t('dialog.you')}: </span>
          {m.role === 'ai' ? <AiText text={m.body} /> : m.body}
        </li>
      ))}
    </ol>
  );
}
