import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiError, Button, Page } from '@cortex/platform-ui';
import { api } from '../api';
import { AppNav, linkClass } from '../components/AppNav';
import { CheckinCard } from '../components/CheckinCard';
import { SignedOut } from '../components/SignedOut';
import { isSignedOut } from '../errors';
import { useAporiaT } from '../t';
import { errorText, useLocale } from '../useLocale';

export function Journal() {
  const t = useAporiaT();
  const locale = useLocale();
  const nav = useNavigate();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['aporia', 'journal', locale], queryFn: () => api.journal(locale), retry: false });
  const home = useQuery({ queryKey: ['aporia', 'home', locale], queryFn: () => api.home(locale), retry: false });
  const [confirming, setConfirming] = useState(false);
  const [phrase, setPhrase] = useState('');
  const wipe = useMutation({
    mutationFn: (p: string) => api.deleteEverything(p),
    onSuccess: () => {
      setPhrase('');
      qc.setQueryData(['me'], null);
      nav('/no-access', { replace: true });
    },
  });

  if (q.error instanceof ApiError && q.error.status === 403) {
    return <Page title={t('journal.title')}><p>{t('home.needInvitation')}</p></Page>;
  }
  if (isSignedOut(q.error)) return <Page title={t('journal.title')}><SignedOut /></Page>;
  if (q.isError) {
    return (
      <Page title={t('journal.title')}>
        <p role="alert" className="mb-4 text-red-700">{errorText(q.error, t)}</p>
        <Button variant="secondary" onClick={() => void q.refetch()} disabled={q.isFetching} className="min-h-11 text-base">{t('home.retry')}</Button>
      </Page>
    );
  }

  const checkins = home.data?.checkins ?? [];
  const items = q.data?.items ?? [];
  const status = { open: t('journal.statusOpen'), closed: t('journal.statusClosed'), crisis: t('journal.statusCrisis') };
  const wipeError = wipe.error instanceof ApiError && wipe.error.code === 'forbidden' ? t('journal.deleteAllForbidden') : wipe.error ? errorText(wipe.error, t) : null;

  return (
    <Page title={t('journal.title')}>
      <AppNav links={['home', 'newSession']} />
      {checkins.length ? <ul className="mb-8 space-y-3">{checkins.map((c) => <CheckinCard key={`${c.sessionId}:${c.positionIdx}`} c={c} />)}</ul> : null}
      {!q.data ? <p aria-busy="true">{t('home.loading')}</p> : null}
      {q.data && items.length === 0 ? <p>{t('journal.empty')}</p> : null}
      {items.length ? (
        <section aria-labelledby="journal-sessions">
          <h2 id="journal-sessions" className="sr-only">{t('journal.lists')}</h2>
          <ol className="space-y-4">
            {items.map((s) => (
              <li key={s.id} className="rounded-lg border bg-white p-4">
                <Link to={`/aporia/journal/${encodeURIComponent(s.id)}`} className="block min-h-11 hover:underline">
                  <span className="text-base text-stone-600">{new Date(s.createdAt).toLocaleDateString(locale)} · {s.spreadName} · {status[s.status]}</span>
                  <span className="mt-1 block font-serif text-base">{s.situationExcerpt}</span>
                </Link>
                {s.cards.length ? (
                  <ul className="mt-2 text-base">
                    {s.cards.map((c, i) => <li key={i}><b>{c.name}</b>{c.insight ? <> — <span className="italic">{c.insight}</span></> : null}</li>)}
                  </ul>
                ) : null}
              </li>
            ))}
          </ol>
        </section>
      ) : null}
      <div className="mt-10 space-y-3 border-t pt-6 text-base">
        <a href={api.exportUrl} download className={linkClass}>{t('journal.export')}</a>
        {!confirming ? (
          <div><Button variant="danger" onClick={() => setConfirming(true)} className="min-h-11 text-base">{t('journal.deleteAll')}</Button></div>
        ) : (
          <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); if (phrase.trim() && !wipe.isPending) wipe.mutate(phrase); }}>
            <label className="block">{t('journal.deleteAllConfirm')}
              <input type="password" value={phrase} onChange={(e) => setPhrase(e.target.value)} autoComplete="off" spellCheck={false} className="mt-1 min-h-11 w-full rounded border p-2 font-mono text-base" />
            </label>
            {wipeError ? <p role="alert" className="text-red-700">{wipeError}</p> : null}
            <div className="flex flex-wrap gap-2">
              <Button type="submit" variant="danger" disabled={!phrase.trim() || wipe.isPending} className="min-h-11 text-base">{t('journal.confirmDelete')}</Button>
              <Button type="button" variant="secondary" disabled={wipe.isPending} onClick={() => { setConfirming(false); setPhrase(''); wipe.reset(); }} className="min-h-11 text-base">{t('journal.cancel')}</Button>
            </div>
          </form>
        )}
      </div>
    </Page>
  );
}
