import { Link } from 'react-router-dom';
import { Page } from '@cortex/platform-ui';
import { useCommonT } from '@cortex/platform-i18n';

export function NoAccess() {
  const t = useCommonT();
  return (
    <Page>
      <p className="mb-4">{t('auth.noAccess')}</p>
      <Link to="/login" className="underline focus-visible:outline focus-visible:outline-2">{t('auth.haveAccount')}</Link>
    </Page>
  );
}
