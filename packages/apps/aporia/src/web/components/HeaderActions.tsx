import { Link, useLocation } from 'react-router-dom';
import { useAporiaT } from '../t';
import { primaryLinkClass } from './linkClasses';

export function HeaderActions() {
  const t = useAporiaT();
  const { pathname } = useLocation();
  const current = (path: string) => (pathname === path ? 'page' : undefined);
  return (
    <>
      <Link to="/aporia/start" aria-current={current('/aporia/start')} className={primaryLinkClass}>{t('nav.newSession')}</Link>
      <Link
        to="/aporia/journal"
        aria-current={current('/aporia/journal')}
        aria-label={t('nav.journal')}
        title={t('nav.journal')}
        className="inline-flex min-h-11 min-w-11 items-center justify-center rounded focus-visible:outline focus-visible:outline-2"
      >
        <svg aria-hidden="true" viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
          <path d="M3 12a9 9 0 1 0 3-6.7" />
          <path d="M3 4v5h5" />
          <path d="M12 7v5l3 2" />
        </svg>
      </Link>
    </>
  );
}
