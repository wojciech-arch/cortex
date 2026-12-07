import { useEffect, useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Button } from '@cortex/platform-ui';
import { api, discussionKey, discussionsKey, type SideStatus } from '../api';
import { useBetweenT } from '../t';
import { errorText } from '../useLocale';

/** `busy` is true while an answer is being sent or retried; the server refuses "done" then, so the button waits too. */
export function DoneButton({ discussionId, mine, closingAsked, busy = false }: { discussionId: string; mine: SideStatus; closingAsked: boolean; busy?: boolean }) {
  const t = useBetweenT();
  const qc = useQueryClient();
  const [askedHere, setAskedHere] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const dialog = useRef<HTMLElement>(null);
  const refresh = () => Promise.all([qc.invalidateQueries({ queryKey: discussionKey(discussionId) }), qc.invalidateQueries({ queryKey: discussionsKey })]);
  const closing = useMutation({ mutationFn: () => api.closing(discussionId), onSuccess: async () => { setAskedHere(true); await refresh(); } });
  const done = useMutation({ mutationFn: () => api.done(discussionId), onSuccess: async () => { setConfirming(false); await refresh(); } });
  const undo = useMutation({ mutationFn: () => api.undoDone(discussionId), onSuccess: refresh });
  useEffect(() => { if (confirming) dialog.current?.focus(); }, [confirming]);
  const asked = closingAsked || askedHere;

  if (mine === 'done') {
    return (
      <div className="space-y-3">
        <p role="status">{t('done.waiting')}</p>
        {undo.isError ? <p role="alert" className="text-[color:var(--between-alert)]">{errorText(undo.error, t)}</p> : null}
        <Button variant="secondary" disabled={undo.isPending} onClick={() => undo.mutate()}>{t('done.undo')}</Button>
      </div>
    );
  }
  const press = () => { if (asked) setConfirming(true); else closing.mutate(); };
  return (
    <div className="space-y-3">
      {confirming ? (
        <section ref={dialog} role="dialog" aria-labelledby="done-consent" tabIndex={-1}
          className="space-y-3 rounded-lg border border-stone-300 bg-[var(--ui-card-bg,#fafaf9)] p-4">
          <p id="done-consent">{t('done.consent')}</p>
          <div className="flex flex-wrap gap-2">
            <Button disabled={busy || done.isPending} onClick={() => done.mutate()}>{t('done.confirm')}</Button>
            <Button variant="secondary" onClick={() => setConfirming(false)}>{t('done.cancel')}</Button>
          </div>
        </section>
      ) : <Button variant="secondary" disabled={busy || closing.isPending} onClick={press}>{t('done.button')}</Button>}
      {asked && !confirming ? <p className="text-[color:var(--between-muted)]">{t('done.closingHelp')}</p> : null}
      {closing.isError ? <p role="alert" className="text-[color:var(--between-alert)]">{errorText(closing.error, t)}</p> : null}
      {done.isError ? <p role="alert" className="text-[color:var(--between-alert)]">{errorText(done.error, t)}</p> : null}
    </div>
  );
}
