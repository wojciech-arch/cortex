import { useId, useState } from 'react';
import { useIsMutating, useMutation, useQueryClient } from '@tanstack/react-query';
import { api, type SessionCard } from '../api';
import { useAporiaT } from '../t';
import { errorText } from '../useLocale';
import { AiText } from './AiText';
import { Thread } from './DialogRecord';

export const sessionKey = (id: string) => ['aporia', 'session', id];

/**
 * Reveal state for the cards of one session. One mutation serves every card, so the phone list and the
 * desktop grid, which both render the same cards, call the reveal endpoint once per card.
 */
export function useReveals(sessionId: string, open: boolean) {
  const qc = useQueryClient();
  const [optimistic, setOptimistic] = useState<ReadonlySet<number>>(new Set());
  const [errors, setErrors] = useState<Readonly<Record<number, unknown>>>({});
  const mutation = useMutation({
    mutationFn: (pos: number) => api.revealCard(sessionId, pos),
    onError: (error, pos) => {
      setOptimistic((s) => new Set([...s].filter((p) => p !== pos)));
      setErrors((e) => ({ ...e, [pos]: error }));
    },
    onSettled: () => qc.invalidateQueries({ queryKey: sessionKey(sessionId) }),
  });
  return {
    isShown: (card: SessionCard) => card.revealedAt !== null || (open
      ? optimistic.has(card.positionIdx)
      : Boolean(card.insight || card.atlasInsight || card.messages.length || card.rejected || card.moveAccepted)),
    reveal(card: SessionCard) {
      if (!open || card.revealedAt !== null) return;
      const pos = card.positionIdx;
      setOptimistic((s) => new Set(s).add(pos));
      setErrors(({ [pos]: _cleared, ...rest }) => rest);
      mutation.mutate(pos);
    },
    errorFor: (card: SessionCard): unknown => open ? errors[card.positionIdx] ?? null : null,
  };
}

export interface CardDetailProps {
  sessionId: string;
  card: SessionCard;
  open: boolean;
  insightText: string;
  insightError: unknown;
  onInsightChange: (text: string) => void;
  onInsightBlur: () => void;
  onCrisis: () => void;
}

/** The controls of a revealed card, shared by the phone list, the single-card page and the desktop panel. */
export function CardDetail({ sessionId, card, open, insightText, insightError, onInsightChange, onInsightBlur, onCrisis }: CardDetailProps) {
  const t = useAporiaT();
  const qc = useQueryClient();
  const insightId = useId();
  const pos = card.positionIdx;
  const refresh = () => qc.invalidateQueries({ queryKey: sessionKey(sessionId) });
  const reject = useMutation({ mutationFn: (rejected: boolean) => api.patchCard(sessionId, pos, { rejected }), onSettled: refresh });
  const move = useMutation({ mutationFn: (moveAccepted: boolean) => api.patchCard(sessionId, pos, { moveAccepted }), onSettled: refresh });
  // The phone list and the desktop panel both render this card: the shared mutation key keeps either button from firing while the other's request runs.
  const atlasKey = ['aporia', 'atlas-insight', sessionId, pos];
  const atlasRunning = useIsMutating({ mutationKey: atlasKey }) > 0;
  const atlas = useMutation({
    mutationKey: atlasKey,
    mutationFn: () => api.atlasInsight(sessionId, pos),
    onSuccess: (result) => { if ('crisis' in result) onCrisis(); },
    onSettled: refresh,
  });
  const rejected = reject.isPending && reject.variables !== undefined ? reject.variables : card.rejected;
  const error = reject.error ?? move.error ?? atlas.error ?? insightError;

  return (
    <div className="space-y-4">
      {open && error ? <p role="alert" className="text-base text-ap-alert">{errorText(error, t)}</p> : null}
      {card.messages.length > 0 ? <Thread messages={card.messages} /> : null}
      {card.atlasInsight ? (
        <section aria-labelledby={`${insightId}-atlas`} className="space-y-2">
          <h3 id={`${insightId}-atlas`} className="text-sm font-medium uppercase tracking-[0.2em] text-ap-muted">{t('card.atlasInsight')}</h3>
          <AiText text={card.atlasInsight} />
        </section>
      ) : open ? (
        <div>
          <button type="button" aria-busy={atlasRunning} disabled={atlasRunning} onClick={() => atlas.mutate()}
            className="min-h-11 rounded-full border border-ap-line px-4 text-base disabled:opacity-60">
            {t('card.atlasInsight')}
          </button>
          {atlasRunning ? <p role="status" className="mt-2 text-base text-ap-muted">{t('card.atlasInsightLoading')}</p> : null}
        </div>
      ) : null}
      {open ? <>
        <button type="button" aria-pressed={rejected} disabled={reject.isPending} onClick={() => reject.mutate(!rejected)}
          className={`min-h-11 rounded-full border px-4 text-base disabled:opacity-60 ${rejected ? 'border-[color:var(--aporia-accent)] bg-[color:var(--aporia-accent)] text-[color:var(--aporia-ivory)]' : 'border-ap-line'}`}>
          {t('card.rejected')}
        </button>
        <div>
          <label htmlFor={insightId} className="block text-base">{t('dialog.insightLabel')}</label>
          <input id={insightId} value={insightText} maxLength={300} aria-describedby={`${insightId}-count`}
            onChange={(e) => onInsightChange(e.target.value)} onBlur={onInsightBlur}
            className="mt-1 min-h-11 w-full rounded border border-ap-line p-2 text-base" />
          <p id={`${insightId}-count`} role="status" className="text-sm text-ap-muted">{insightText.trim().length} / 300</p>
        </div>
        {card.card.move ? (
          <label className="flex min-h-11 items-center gap-3 text-base">
            <input type="checkbox" className="h-5 w-5 shrink-0" checked={card.moveAccepted} disabled={move.isPending}
              onChange={(e) => move.mutate(e.target.checked)} />
            <span>{t('dialog.acceptMove')}: <span className="italic">{card.card.move}</span></span>
          </label>
        ) : null}
      </> : <>
        {card.rejected ? <p className="text-base font-medium">{t('card.rejected')}</p> : null}
        {card.insight ? (
          <section aria-labelledby={insightId} className="space-y-2">
            <h3 id={insightId} className="text-sm font-medium uppercase tracking-[0.2em] text-ap-muted">{t('session.savedInsight')}</h3>
            <p className="whitespace-pre-wrap text-base">{card.insight}</p>
          </section>
        ) : null}
        {card.moveAccepted && card.card.move ? (
          <p className="text-base">{t('checkin.move')}: <span className="italic">{card.card.move}</span>{card.checkinNote ? <> — {card.checkinNote}</> : null}</p>
        ) : null}
      </>}
    </div>
  );
}
