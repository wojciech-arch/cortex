import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ApiError, Button, Page } from '@cortex/platform-ui';
import { api } from '../api';
import { CheckinCard } from '../components/CheckinCard';
import { useAporiaT } from '../t';
import { errorText, useLocale } from '../useLocale';

export function Home() {
  const t = useAporiaT();
  const locale = useLocale();
  const q = useQuery({ queryKey: ['aporia', 'home', locale], queryFn: () => api.home(locale), retry: false });
  const tagline = <p className="mb-6 font-serif text-lg italic">{t('home.tagline')}</p>;

  if (q.error instanceof ApiError && q.error.status === 401) {
    return (
      <Page title="APORIA">
        {tagline}
        <Link to="/aporia/restore" className="underline">{t('home.haveJournal')}</Link>
      </Page>
    );
  }
  if (q.error instanceof ApiError && q.error.status === 403) {
    return (
      <Page title="APORIA">
        {tagline}
        <p>{t('home.needInvitation')}</p>
      </Page>
    );
  }
  if (q.isError) {
    return (
      <Page title="APORIA">
        {tagline}
        <p role="alert" className="mb-4 text-red-700">{errorText(q.error, t)}</p>
        <Button variant="secondary" onClick={() => void q.refetch()} disabled={q.isFetching}>{t('home.retry')}</Button>
      </Page>
    );
  }
  const d = q.data;
  if (!d) return <Page title="APORIA">{tagline}<p aria-busy="true">{t('home.loading')}</p></Page>;
  return (
    <Page title="APORIA">
      {tagline}
      {d.checkins.length ? <ul className="mb-8 space-y-3">{d.checkins.map((c) => <CheckinCard key={`${c.sessionId}:${c.positionIdx}`} c={c} />)}</ul> : null}
      <div className="flex flex-col gap-3">
        {d.openSessionId ? <Link to={`/aporia/s/${encodeURIComponent(d.openSessionId)}`} className="underline">{t('home.continue')}</Link> : null}
        {d.drawableCount === 0 ? <p>{t('home.deckNotReady')}</p> : null}
        {d.drawableCount > 0 && d.sessionsLeftToday > 0 ? (
          <>
            <Link to="/aporia/start" className="inline-block rounded-md bg-stone-900 px-5 py-3 text-center font-serif text-lg text-stone-50 hover:bg-stone-700">{t('home.start')}</Link>
            <p className="text-sm text-stone-600">{t('home.sessionsLeft', { count: d.sessionsLeftToday })}</p>
          </>
        ) : null}
        {d.sessionsLeftToday === 0 ? <p>{t('home.noSessionsLeft')}</p> : null}
        <Link to="/aporia/journal" className="underline">{t('home.journal')}</Link>
      </div>
    </Page>
  );
}
