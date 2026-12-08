import { useEffect, useId, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Button, CrisisScreen } from '@cortex/platform-ui';
import { api, discussionKey, discussionsKey, type DiscussionView, type InterviewResult } from '../api';
import { useBetweenT } from '../t';
import { errorCode, errorText } from '../useLocale';
import { CloseControl } from './CloseControl';
import { DoneButton } from './DoneButton';
import { CloserLabel } from './CloserLabel';
import { StatusLine } from './StatusLine';

// The server stores the answer before it asks the model, so these failures leave nothing to retype.
const SAVED_BEFORE_FAILING = ['ai-unavailable', 'ai-user-quota', 'ai-budget'];

export function Talk({ view }: { view: DiscussionView }) {
  const t = useBetweenT();
  const qc = useQueryClient();
  const round = view.rounds[view.rounds.length - 1];
  const messages = (round?.messages ?? []).filter((m) => m.side === view.side);
  const [draft, setDraft] = useState('');
  const [crisis, setCrisis] = useState(false);
  const [menu, setMenu] = useState(false);
  const [closer, setCloser] = useState(false);
  const canBringCloser = view.closeness.canBringCloser;
  const closerReason = useId();
  useEffect(() => { if (!canBringCloser) setCloser(false); }, [canBringCloser]);

  const refresh = () => Promise.all([qc.invalidateQueries({ queryKey: discussionKey(view.id) }), qc.invalidateQueries({ queryKey: discussionsKey })]);
  const onResult = (r: InterviewResult) => { if (r.kind === 'crisis') setCrisis(true); };
  const send = useMutation({
    mutationFn: (text: string) => api.send(view.id, text, closer && canBringCloser),
    onSuccess: (r) => { setDraft(''); setCloser(false); onResult(r); },
    onError: (err) => { if (SAVED_BEFORE_FAILING.includes(errorCode(err) ?? '')) setDraft(''); },
    onSettled: refresh,
  });
  const retry = useMutation({
    mutationFn: () => api.retry(view.id, closer && canBringCloser),
    onSuccess: (r) => { send.reset(); setCloser(false); onResult(r); },
    onSettled: refresh,
  });

  const busy = send.isPending || retry.isPending;
  const error = retry.error ?? send.error;
  const lastIsMine = messages[messages.length - 1]?.role === 'user';
  const canRetry = !busy && (errorCode(send.error) === 'ai-unavailable' || (lastIsMine && !send.isError));
  const done = view.mine === 'done';

  return (
    <div className="space-y-6">
      <header className="space-y-1">
        <h1 className="break-words text-2xl font-medium">{view.topic}</h1>
        <StatusLine status={view.theirs} />
        <p className="text-[color:var(--between-muted)]">
          {view.closeness.percent === null ? t('closer.notYet') : t('closer.percent', { percent: view.closeness.percent })}
          <span className="block text-sm">{t('closer.help')}</span>
        </p>
      </header>

      {crisis ? <CrisisScreen /> : null}

      {messages.length === 0 ? <p className="rounded-lg bg-stone-100 p-4 text-stone-700">{t('talk.notTherapist')}</p> : (
        <ol className="space-y-3" aria-live="polite">
          {messages.map((m) => (
            <li key={m.id} className={m.role === 'user' ? 'ml-8 break-words rounded-lg bg-teal-50 p-3 text-stone-900' : 'mr-8 break-words rounded-lg border border-stone-200 p-3'}>
              <CloserLabel show={m.closer} />{m.text}
            </li>
          ))}
        </ol>
      )}

      {busy ? <p role="status" className="text-[color:var(--between-muted)]">{t('talk.waitingForQuestion')}</p> : null}
      {error ? <p role="alert" className="text-[color:var(--between-alert)]">{errorCode(error) === 'ai-unavailable' ? t('errors.aiUnavailableSaved') : errorText(error, t)}</p> : null}
      {canRetry ? <Button variant="secondary" onClick={() => retry.mutate()}>{t('talk.retry')}</Button> : null}

      {done ? null : (
        <form onSubmit={(e) => e.preventDefault()} className="space-y-3">
          <textarea value={draft} onChange={(e) => setDraft(e.target.value)} rows={5} maxLength={4000} aria-label={t('talk.placeholder')}
            placeholder={t('talk.placeholder')} className="w-full rounded border border-stone-300 bg-white p-3 text-base text-stone-900" />
          <label className="flex min-h-11 items-center gap-3">
            <input type="checkbox" className="h-6 w-6 accent-teal-700" checked={closer && canBringCloser}
              disabled={busy || !canBringCloser} aria-describedby={canBringCloser ? undefined : closerReason}
              onChange={(e) => setCloser(e.target.checked)} />
            <span>{t('closer.switch')}</span>
          </label>
          {canBringCloser ? null : <p id={closerReason} className="text-sm text-[color:var(--between-muted)]">{t('closer.nothing')}</p>}
          <Button type="button" disabled={busy || draft.trim() === ''} onClick={() => send.mutate(draft.trim())}>{busy ? t('talk.sending') : t('talk.send')}</Button>
        </form>
      )}

      <DoneButton discussionId={view.id} mine={view.mine} closingAsked={view.closingAsked} busy={busy} />

      <div className="space-y-3 border-t border-stone-200 pt-4">
        <Button variant="secondary" aria-expanded={menu} onClick={() => setMenu((v) => !v)}>{t('talk.menu')}</Button>
        {menu ? <CloseControl discussionId={view.id} label={t('talk.close')} /> : null}
      </div>
    </div>
  );
}
