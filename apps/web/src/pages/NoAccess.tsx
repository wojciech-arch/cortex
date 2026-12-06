import { Link } from 'react-router-dom';
import { Page } from '@cortex/platform-ui';
import { useCommonT } from '@cortex/platform-i18n';

const linkClass = 'inline-flex min-h-11 items-center underline focus-visible:outline focus-visible:outline-2';

export function NoAccess({ appSlugs }: { appSlugs: readonly string[] }) {
  const t = useCommonT();
  const many = appSlugs.length > 1;
  return (
    <Page>
      <p className="mb-4">{t('auth.noAccess')}</p>
      <ul className="space-y-2">
        {appSlugs.map((slug) => (
          <li key={slug}><Link to={`/${slug}/restore`} className={linkClass}>{t('phrase.restoreTitle')}{many ? ` (${slug})` : ''}</Link></li>
        ))}
        <li><Link to="/login" className={linkClass}>{t('auth.haveAccount')}</Link></li>
      </ul>
    </Page>
  );
}
