import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button, CrisisScreen, Page } from '@cortex/platform-ui';
import { api, type SessionCard, type SessionDetail } from '../api';
import { CardDetail, sessionKey, useReveals } from '../components/CardDetail';
import { DialogPanel } from '../components/DialogPanel';
import { DialogRecord } from '../components/DialogRecord';
import { RevealCard } from '../components/RevealCard';
import { SpreadBoard } from '../components/SpreadBoard';
import { SignedOut } from '../components/SignedOut';
import { isSignedOut } from '../errors';
import { useAporiaT } from '../t';
import { errorText } from '../useLocale';

export function SessionPage() {
  const { id = '' } = useParams();
  return <SessionView key={id} id={id} />;
}

/** The trimmed draft when it differs from the saved insight, otherwise undefined (nothing to save). */
function unsavedInsight(card: SessionCard, draft: string | undefined): string | null | undefined {
  if (draft === undefined) return undefined;
  const value = draft.trim() || null;
  return value === card.insight ? undefined : value;
}

function SessionView({ id }: { id: string }) {
  const t = useAporiaT();
  const nav = useNavigate();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: sessionKey(id), queryFn: () => api.session(id), retry: false });
  const [drafts, setDrafts] = useState<Record<number, string>>({});
  const [crisis, setCrisis] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const insight = useMutation({
    mutationFn: (v: { pos: number; insight: string | null }) => api.patchCard(id, v.pos, { insight: v.insight }),
    onSettled: () => qc.invalidateQueries({ queryKey: sessionKey(id) }),
  });
  const close = useMutation({
    mutationFn: () => api.closeSession(id),
    onSuccess: async () => {
      qc.setQueryData<SessionDetail>(sessionKey(id), (session) => session ? { ...session, status: 'closed' } : undefined);
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['aporia', 'home'] }),
        qc.invalidateQueries({ queryKey: ['aporia', 'journal'] }),
      ]);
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
  if (crisis || s.status === 'crisis') return <Page><CrisisScreen /><p className="mt-4 text-base">{t('dialog.endedCrisis')}</p></Page>;

  const isOpen = s.status === 'open';
  const legacy = s.cards.some((c) => c.messages.length > 0);
  const allRevealed = s.cards.every((c) => c.revealedAt !== null);

  async function saveInsight(card: SessionCard): Promise<boolean> {
    const value = unsavedInsight(card, drafts[card.positionIdx]);
    if (value === undefined || !isOpen) return true;
    try {
      await insight.mutateAsync({ pos: card.positionIdx, insight: value });
      return true;
    } catch {
      return false;
    }
  }
  async function finish(cards: SessionCard[]) {
    for (const card of cards) {
      if (!(await saveInsight(card))) return;
    }
    close.mutate();
  }

  const board = s.cards.length >= 2;
  const reading = board ? 'md:max-w-2xl' : '';
  const detailOf = (c: SessionCard) => (
    <CardDetail sessionId={id} card={c} open={isOpen} insightText={drafts[c.positionIdx] ?? c.insight ?? ''}
      insightError={insight.variables?.pos === c.positionIdx ? insight.error : null}
      onInsightChange={(text) => setDrafts((d) => ({ ...d, [c.positionIdx]: text }))}
      onInsightBlur={() => void saveInsight(c)} onCrisis={() => setCrisis(true)} />
  );

  return (
    <Page className={board ? 'md:max-w-5xl' : ''}>
      <h1 ref={heading} tabIndex={-1} className={`text-3xl tracking-wide outline-none ${reading}`}>{s.spread.name}</h1>
      {!isOpen ? <p className="mt-2 text-base font-medium text-ap-muted">{t('session.closed')}</p> : null}
      <figure className={`mt-4 ${reading}`}>
        <figcaption className="sr-only">{t('session.situation')}</figcaption>
        <blockquote className="whitespace-pre-wrap border-l-2 border-[color:var(--aporia-accent)] pl-4 text-base italic leading-relaxed">{s.situation}</blockquote>
      </figure>
      {board ? (
        <SpreadBoard sessionId={id} cards={s.cards} positions={s.spread.positions} open={isOpen} renderDetail={detailOf} />
      ) : (
        <ol className="mt-10">
          {s.cards.map((c) => {
            const position = s.spread.positions.find((p) => p.idx === c.positionIdx);
            return (
              <CardItem key={c.positionIdx} sessionId={id} card={c} open={isOpen} label={position?.label ?? ''} meaning={position?.meaning ?? ''}>
                {detailOf(c)}
              </CardItem>
            );
          })}
        </ol>
      )}
      {isOpen ? (
        !legacy && allRevealed ? <div className={reading}><DialogPanel session={s} onCrisis={() => setCrisis(true)} /></div> : null
      ) : <DialogRecord session={s} className={`mt-12 ${reading}`} />}
      {isOpen ? (
        <div className={`mt-12 ${reading}`}>
          {close.error ? <p role="alert" className="mb-3 text-base text-ap-alert">{errorText(close.error, t)}</p> : null}
          <Button onClick={() => void finish(s.cards)} disabled={close.isPending || insight.isPending} className="w-full sm:w-auto">
            {t('dialog.finish')}
          </Button>
        </div>
      ) : null}
    </Page>
  );
}

function CardItem({ sessionId, card, open, label, meaning, children }: { sessionId: string; card: SessionCard; open: boolean; label: string; meaning: string; children: ReactNode }) {
  const t = useAporiaT();
  const headingId = useId();
  const reveals = useReveals(sessionId, open);
  const error = reveals.errorFor(card);

  return (
    <li aria-labelledby={headingId}>
      <h2 id={headingId} className="text-sm font-medium uppercase tracking-[0.2em] text-ap-muted">
        {t('card.position', { n: 1 })} · {label}
      </h2>
      <p className="mb-4 mt-1 text-base">{meaning}</p>
      <RevealCard card={card.card} revealed={reveals.isShown(card)} onReveal={open ? () => reveals.reveal(card) : undefined} describedBy={headingId} />
      {error ? <p role="alert" className="mt-3 text-base text-ap-alert">{errorText(error, t)}</p> : null}
      {reveals.isShown(card) ? <div className="mt-4">{children}</div> : null}
    </li>
  );
}
