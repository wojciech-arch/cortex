import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ApiError, Button, Page } from '@cortex/platform-ui';
import { api } from '../api';
import { linkClass } from '../components/AppNav';
import { CheckinCard } from '../components/CheckinCard';
import { ContentLanguageNotice } from '../components/ContentLanguageNotice';
import { Manifest, PublicManifest } from '../components/Manifest';
import { isSignedOut } from '../errors';
import { useAporiaT } from '../t';
import { errorText, useLocale } from '../useLocale';

export function Home() {
  const t = useAporiaT();
  const locale = useLocale();
  const q = useQuery({ queryKey: ['aporia', 'home', locale], queryFn: () => api.home(locale), retry: false });
  const intro = (
    <>
      <p className="mb-6 font-serif text-lg italic">{t('home.tagline')}</p>
      <ContentLanguageNotice />
    </>
  );

  if (isSignedOut(q.error)) {
    return (
      <Page title="APORIA">
        {intro}
        <Link to="/aporia/restore" className={linkClass}>{t('home.haveJournal')}</Link>
        <PublicManifest />
      </Page>
    );
  }
  if (q.error instanceof ApiError && q.error.status === 403) {
    return (
      <Page title="APORIA">
        {intro}
        <p className="text-base">{t('home.needInvitation')}</p>
        <PublicManifest />
      </Page>
    );
  }
  if (q.isError) {
    return (
      <Page title="APORIA">
        {intro}
        <p role="alert" className="mb-4 text-red-700">{errorText(q.error, t)}</p>
        <Button variant="secondary" onClick={() => void q.refetch()} disabled={q.isFetching} className="min-h-11 text-base">{t('home.retry')}</Button>
      </Page>
    );
  }
  const d = q.data;
  if (!d) return <Page title="APORIA">{intro}<p aria-busy="true">{t('home.loading')}</p></Page>;
  return (
    <Page title="APORIA">
      {intro}
      {d.checkins.length ? <ul className="mb-8 space-y-3">{d.checkins.map((c) => <CheckinCard key={`${c.sessionId}:${c.positionIdx}`} c={c} />)}</ul> : null}
      <div className="flex flex-col gap-3">
        {d.openSessionId ? <Link to={`/aporia/s/${encodeURIComponent(d.openSessionId)}`} className={linkClass}>{t('home.continue')}</Link> : null}
        {d.drawableCount === 0 ? <p className="text-base">{t('home.deckNotReady')}</p> : null}
        {d.drawableCount > 0 && d.sessionsLeftToday > 0 ? (
          <>
            <Link to="/aporia/start" className="inline-flex min-h-11 items-center justify-center rounded-md bg-stone-900 px-5 py-3 text-center font-serif text-lg text-stone-50 hover:bg-stone-700">{t('home.start')}</Link>
            <p className="text-base text-stone-600">{t('home.sessionsLeft', { count: d.sessionsLeftToday })}</p>
          </>
        ) : null}
        {d.sessionsLeftToday === 0 ? <p className="text-base">{t('home.noSessionsLeft')}</p> : null}
        <Link to="/aporia/journal" className={linkClass}>{t('home.journal')}</Link>
      </div>
      <Manifest rows={d.manifest} />
    </Page>
  );
}
