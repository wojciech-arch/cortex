import { Link, useLocation } from 'react-router-dom';
import { useCommonT } from '@cortex/platform-i18n';
import { useAporiaT } from '../t';
import { linkClass } from './linkClasses';

/** Shown in place of a page's content when the API answers 401, so no form sits above a dead end. */
export function SignedOut() {
  const t = useAporiaT();
  const { pathname, search, hash } = useLocation();
  const returnTo = new URLSearchParams({ returnTo: pathname + search + hash });
  return (
    <div className="space-y-2">
      <p className="text-base">{t('signedOut.title')}</p>
      <AccessLinks search={`?${returnTo}`} />
    </div>
  );
}

export function AccessLinks({ search = '' }: { search?: string }) {
  const t = useCommonT();
  return (
    <div className="flex flex-wrap gap-x-6">
      <Link to={{ pathname: '/aporia/restore', search }} className={linkClass}>{t('phrase.restoreTitle')}</Link>
      <Link to={{ pathname: '/login', search }} className={linkClass}>{t('auth.haveAccount')}</Link>
    </div>
  );
}
