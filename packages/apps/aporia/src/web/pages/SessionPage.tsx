import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button, CrisisScreen, Page } from '@cortex/platform-ui';
import { api, type SessionCard } from '../api';
import { Dialog } from '../components/Dialog';
import { RevealCard } from '../components/RevealCard';
import { useAporiaT } from '../t';
import { errorText } from '../useLocale';

export function SessionPage() {
  const { id = '' } = useParams();
  return <SessionView key={id} id={id} />;
}

function SessionView({ id }: { id: string }) {
  const t = useAporiaT();
  const nav = useNavigate();
  const qc = useQueryClient();
  const key = ['aporia', 'session', id];
  const q = useQuery({ queryKey: key, queryFn: () => api.session(id), retry: false });
  const [current, setCurrent] = useState(0);
  const [revealed, setRevealed] = useState<Set<number>>(new Set());
  const [draft, setDraft] = useState<{ pos: number; text: string } | null>(null);
  const refresh = () => qc.invalidateQueries({ queryKey: key });

  const reveal = useMutation({ mutationFn: (pos: number) => api.revealCard(id, pos), onSettled: refresh });
  const patch = useMutation({ mutationFn: (v: { pos: number; insight?: string | null; moveAccepted?: boolean }) => api.patchCard(id, v.pos, { insight: v.insight, moveAccepted: v.moveAccepted }), onSettled: refresh });
  const close = useMutation({
    mutationFn: () => api.closeSession(id),
    onSuccess: async () => { await qc.invalidateQueries({ queryKey: ['aporia', 'home'] }); nav('/aporia/journal'); },
  });

  const s = q.data;
  useEffect(() => {
    if (s) setRevealed(new Set(s.cards.filter((c) => c.revealedAt !== null).map((c) => c.positionIdx)));
  }, [s?.id]);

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
  if (s.status === 'crisis') return <Page><CrisisScreen /><p className="mt-4 text-sm">{t('dialog.endedCrisis')}</p></Page>;

  const card: SessionCard | undefined = s.cards[current];
  const position = s.spread.positions[current];
  if (!card || !position) return null;
  const isOpen = s.status === 'open';
  const isRevealed = revealed.has(current);
  const forCard = <V,>(m: { error: unknown; variables?: V }, pos: (v: V) => number) => (m.error && m.variables !== undefined && pos(m.variables) === current ? m.error : null);
  const actionError = forCard(reveal, (v: number) => v) ?? forCard(patch, (v) => v.pos) ?? close.error;
  const savedInsight = card.insight ?? null;
  const insightText = draft?.pos === current ? draft.text : (card.insight ?? '');
  const insightValue = insightText.trim() || null;
  const dirty = insightValue !== savedInsight;

  async function saveInsight(): Promise<boolean> {
    if (!dirty || !isOpen) return true;
    try {
      await patch.mutateAsync({ pos: current, insight: insightValue });
      return true;
    } catch {
      return false;
    }
  }
  async function goNext() {
    if (await saveInsight()) setCurrent(current + 1);
  }
  async function finish() {
    if (await saveInsight()) close.mutate();
  }

  return (
    <Page title={s.spread.name}>
      <p className="mb-4 text-sm text-stone-600">{t('card.position', { n: current + 1 })} · {position.label} — {position.meaning}</p>
      <RevealCard card={card.card} revealed={isRevealed} onReveal={() => {
        setRevealed(new Set(revealed).add(current));
        if (isOpen && card.revealedAt === null) reveal.mutate(current);
      }} />
      {isRevealed ? (
        <section className="mt-6 space-y-4">
          {card.messages.length > 0 ? <Dialog messages={card.messages} disabled pending={false} onSend={async () => false} /> : null}
          {actionError ? <p role="alert" className="text-red-700">{errorText(actionError, t)}</p> : null}
          <div>
            <label htmlFor="insight" className="block">{t('dialog.insightLabel')}</label>
            <input id="insight" value={insightText} maxLength={300} disabled={!isOpen} aria-describedby="insight-count"
              onChange={(e) => setDraft({ pos: current, text: e.target.value })} onBlur={() => void saveInsight()}
              className="mt-1 w-full rounded border p-2 font-serif" />
            <p id="insight-count" role="status" className="text-xs text-stone-500">{insightText.trim().length} / 300</p>
          </div>
          {card.card.move ? (
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={card.moveAccepted} disabled={!isOpen || patch.isPending} onChange={(e) => patch.mutate({ pos: current, moveAccepted: e.target.checked })} />
              <span>{t('dialog.acceptMove')}: <span className="italic">{card.card.move}</span></span>
            </label>
          ) : null}
          <div className="flex gap-2">
            {current < s.cards.length - 1 ? <Button onClick={() => void goNext()} disabled={patch.isPending}>{t('dialog.next')}</Button> : null}
            {isOpen ? <Button variant={current < s.cards.length - 1 ? 'secondary' : 'primary'} onClick={() => void finish()} disabled={close.isPending || patch.isPending}>{t('dialog.finish')}</Button> : null}
          </div>
        </section>
      ) : null}
    </Page>
  );
}
