import { useEffect, useId, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button, CrisisScreen, Page } from '@cortex/platform-ui';
import { api, type SessionCard } from '../api';
import { AiText } from '../components/AiText';
import { DialogPanel } from '../components/DialogPanel';
import { RevealCard } from '../components/RevealCard';
import { SignedOut } from '../components/SignedOut';
import { isSignedOut } from '../errors';
import { useAporiaT } from '../t';
import { errorText } from '../useLocale';

const sessionKey = (id: string) => ['aporia', 'session', id];
const linkClass = 'inline-flex min-h-11 items-center text-base underline';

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
    onSuccess: async () => { await qc.invalidateQueries({ queryKey: ['aporia', 'home'] }); nav('/aporia/journal'); },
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
            <p role="alert" className="mb-4 text-red-700">{errorText(q.error, t)}</p>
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

  return (
    <Page>
      <nav aria-label={t('session.links')} className="mb-4 flex flex-wrap gap-x-6">
        <Link to="/aporia" className={linkClass}>{t('session.home')}</Link>
        <Link to="/aporia/journal" className={linkClass}>{t('session.journal')}</Link>
      </nav>
      <h1 ref={heading} tabIndex={-1} className="font-serif text-3xl tracking-wide outline-none">{s.spread.name}</h1>
      <figure className="mt-4">
        <figcaption className="sr-only">{t('session.situation')}</figcaption>
        <blockquote className="whitespace-pre-wrap border-l-2 border-[color:var(--aporia-accent)] pl-4 text-base italic leading-relaxed">{s.situation}</blockquote>
      </figure>
      <ol className="mt-10 space-y-12">
        {s.cards.map((c) => {
          const position = s.spread.positions.find((p) => p.idx === c.positionIdx);
          return (
            <CardItem key={c.positionIdx} sessionId={id} card={c} open={isOpen}
              label={position?.label ?? ''} meaning={position?.meaning ?? ''}
              insightText={drafts[c.positionIdx] ?? c.insight ?? ''}
              insightError={insight.variables?.pos === c.positionIdx ? insight.error : null}
              onInsightChange={(text) => setDrafts((d) => ({ ...d, [c.positionIdx]: text }))}
              onInsightBlur={() => void saveInsight(c)} />
          );
        })}
      </ol>
      {!legacy && allRevealed && (isOpen || s.dialog.length > 0) ? <DialogPanel session={s} onCrisis={() => setCrisis(true)} /> : null}
      {close.error ? <p role="alert" className="mt-6 text-base text-red-700">{errorText(close.error, t)}</p> : null}
      {isOpen ? (
        <div className="mt-12">
          <Button onClick={() => void finish(s.cards)} disabled={close.isPending || insight.isPending} className="min-h-11 w-full text-base sm:w-auto">
            {t('dialog.finish')}
          </Button>
        </div>
      ) : null}
    </Page>
  );
}

interface CardItemProps {
  sessionId: string;
  card: SessionCard;
  open: boolean;
  label: string;
  meaning: string;
  insightText: string;
  insightError: unknown;
  onInsightChange: (text: string) => void;
  onInsightBlur: () => void;
}

function CardItem({ sessionId, card, open, label, meaning, insightText, insightError, onInsightChange, onInsightBlur }: CardItemProps) {
  const t = useAporiaT();
  const qc = useQueryClient();
  const headingId = useId();
  const insightId = useId();
  const pos = card.positionIdx;
  const [shown, setShown] = useState(card.revealedAt !== null);
  const refresh = () => qc.invalidateQueries({ queryKey: sessionKey(sessionId) });
  const reveal = useMutation({ mutationFn: () => api.revealCard(sessionId, pos), onError: () => setShown(false), onSettled: refresh });
  const reject = useMutation({ mutationFn: (rejected: boolean) => api.patchCard(sessionId, pos, { rejected }), onSettled: refresh });
  const move = useMutation({ mutationFn: (moveAccepted: boolean) => api.patchCard(sessionId, pos, { moveAccepted }), onSettled: refresh });
  const rejected = reject.isPending && reject.variables !== undefined ? reject.variables : card.rejected;
  const error = reveal.error ?? reject.error ?? move.error ?? insightError;

  function onReveal() {
    setShown(true);
    if (open && card.revealedAt === null) reveal.mutate();
  }

  return (
    <li aria-labelledby={headingId}>
      <h2 id={headingId} className="text-sm font-medium uppercase tracking-[0.2em] text-stone-600">
        {t('card.position', { n: pos + 1 })} · {label}
      </h2>
      <p className="mb-4 mt-1 text-base">{meaning}</p>
      <RevealCard card={card.card} revealed={shown} onReveal={onReveal} describedBy={headingId} />
      {error ? <p role="alert" className="mt-3 text-base text-red-700">{errorText(error, t)}</p> : null}
      {shown ? (
        <div className="mt-4 space-y-4">
          {card.messages.length > 0 ? (
            <ol className="space-y-3">
              {card.messages.map((m, i) => (
                <li key={i} className={m.role === 'ai' ? 'text-base' : 'whitespace-pre-wrap border-l-2 border-stone-400 pl-3 text-base text-stone-700'}>
                  <span className="sr-only">{m.role === 'ai' ? t('dialog.guide') : t('dialog.you')}: </span>
                  {m.role === 'ai' ? <AiText text={m.body} /> : m.body}
                </li>
              ))}
            </ol>
          ) : null}
          <button type="button" aria-pressed={rejected} disabled={!open || reject.isPending} onClick={() => reject.mutate(!rejected)}
            className={`min-h-11 rounded-full border px-4 text-base disabled:opacity-60 ${rejected ? 'border-[color:var(--aporia-accent)] bg-[color:var(--aporia-accent)] text-[color:var(--aporia-ivory)]' : 'border-stone-400'}`}>
            {t('card.rejected')}
          </button>
          <div>
            <label htmlFor={insightId} className="block text-base">{t('dialog.insightLabel')}</label>
            <input id={insightId} value={insightText} maxLength={300} disabled={!open} aria-describedby={`${insightId}-count`}
              onChange={(e) => onInsightChange(e.target.value)} onBlur={onInsightBlur}
              className="mt-1 min-h-11 w-full rounded border p-2 text-base" />
            <p id={`${insightId}-count`} role="status" className="text-sm text-stone-600">{insightText.trim().length} / 300</p>
          </div>
          {card.card.move ? (
            <label className="flex min-h-11 items-center gap-3 text-base">
              <input type="checkbox" className="h-5 w-5 shrink-0" checked={card.moveAccepted} disabled={!open || move.isPending}
                onChange={(e) => move.mutate(e.target.checked)} />
              <span>{t('dialog.acceptMove')}: <span className="italic">{card.card.move}</span></span>
            </label>
          ) : null}
        </div>
      ) : null}
    </li>
  );
}
