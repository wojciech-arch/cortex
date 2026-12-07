import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Button } from '@cortex/platform-ui';
import { api } from '../api';
import { useBetweenT } from '../t';
import { errorText } from '../useLocale';

function copyWithSelection(text: string): boolean {
  const box = document.createElement('textarea');
  box.value = text;
  box.setAttribute('readonly', '');
  box.style.cssText = 'position:fixed;top:0;left:0;opacity:0';
  document.body.appendChild(box);
  box.select();
  try {
    return typeof document.execCommand === 'function' && document.execCommand('copy');
  } catch {
    return false;
  } finally {
    box.remove();
  }
}

export function InviteBox({ discussionId, initialUrl }: { discussionId: string; initialUrl?: string }) {
  const t = useBetweenT();
  const loaded = useQuery({ queryKey: ['between', 'invite', discussionId], queryFn: () => api.invite(discussionId), enabled: initialUrl === undefined, retry: false, gcTime: 0 });
  const [renewed, setRenewed] = useState<string | null>(null);
  const [copy, setCopy] = useState<'idle' | 'copied' | 'failed'>('idle');
  const [asking, setAsking] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>();
  useEffect(() => () => clearTimeout(timer.current), []);
  const renew = useMutation({ mutationFn: () => api.renewInvite(discussionId), onSuccess: (r) => { setRenewed(r.url); setAsking(false); setCopy('idle'); } });
  const url = renewed ?? initialUrl ?? loaded.data?.url ?? null;

  const flash = (next: 'copied' | 'failed') => {
    setCopy(next);
    clearTimeout(timer.current);
    if (next === 'copied') timer.current = setTimeout(() => setCopy('idle'), 2000);
  };
  // The clipboard call must happen synchronously inside the click, or Safari rejects it.
  const onCopy = () => {
    if (url === null) return;
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(url).then(() => flash('copied'), () => flash(copyWithSelection(url) ? 'copied' : 'failed'));
      return;
    }
    flash(copyWithSelection(url) ? 'copied' : 'failed');
  };

  return (
    <section aria-labelledby="invite-title" className="space-y-3 rounded-lg border border-stone-300 bg-[var(--ui-card-bg,#fafaf9)] p-4">
      <h2 id="invite-title" className="text-lg font-medium">{t('invite.title')}</h2>
      {url === null ? (loaded.isPending && initialUrl === undefined ? null : <p>{t('invite.none')}</p>) : (
        <>
          <p>{t('invite.help')}</p>
          <input readOnly value={url} aria-label={t('invite.title')} onFocus={(e) => e.currentTarget.select()}
            className="min-h-11 w-full rounded border border-stone-300 bg-white px-3 text-base text-stone-900" />
          <div className="flex flex-wrap items-center gap-3">
            <Button onClick={onCopy}>{t('invite.copy')}</Button>
            {copy === 'copied' ? <span role="status" className="text-[color:var(--between-accent)]">{t('invite.copied')}</span> : null}
          </div>
          {copy === 'failed' ? <p role="alert" className="text-[color:var(--between-alert)]">{t('invite.copyFailed')}</p> : null}
        </>
      )}
      {loaded.isError ? <p role="alert" className="text-[color:var(--between-alert)]">{errorText(loaded.error, t)}</p> : null}
      {renew.isError ? <p role="alert" className="text-[color:var(--between-alert)]">{errorText(renew.error, t)}</p> : null}
      {asking ? (
        <div className="space-y-3">
          <p>{t('invite.renewConfirm')}</p>
          <div className="flex flex-wrap gap-2">
            <Button disabled={renew.isPending} onClick={() => renew.mutate()}>{t('invite.renewYes')}</Button>
            <Button variant="secondary" onClick={() => setAsking(false)}>{t('invite.cancel')}</Button>
          </div>
        </div>
      ) : <Button variant="secondary" onClick={() => setAsking(true)}>{t('invite.renew')}</Button>}
    </section>
  );
}
