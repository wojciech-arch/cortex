import { Link } from 'react-router-dom';
import { useAppChrome } from '@cortex/platform-ui';
import { useAporiaT } from '../t';

export const linkClass = 'inline-flex min-h-11 items-center text-base underline';
const navLink = 'inline-flex min-h-11 items-center text-base underline';
export const primaryLinkClass = 'inline-flex min-h-11 items-center justify-center rounded-md px-4 py-2 text-base font-medium no-underline bg-[var(--ui-primary-bg,#1c1917)] text-[color:var(--ui-primary-ink,#fafaf9)] hover:bg-[var(--ui-primary-hover-bg,#44403c)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2';

export function AppNav() {
  const t = useAporiaT();
  const { isAdmin } = useAppChrome();
  return (
    <nav aria-label={t('nav.label')} className="mb-4 flex flex-wrap items-center gap-x-4">
      <Link to="/aporia" className={`${navLink} mr-auto font-medium no-underline`}>APORIA</Link>
      <Link to="/aporia/start" className={primaryLinkClass}>{t('nav.newSession')}</Link>
      <Link to="/aporia/journal" className={navLink}>{t('nav.journal')}</Link>
      {isAdmin ? <Link to="/aporia/admin" className={navLink}>{t('nav.admin')}</Link> : null}
    </nav>
  );
}
