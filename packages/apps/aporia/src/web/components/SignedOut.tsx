import { Link } from 'react-router-dom';
import { useAporiaT } from '../t';
import { linkClass } from './linkClasses';

/** Shown in place of a page's content when the API answers 401, so no form sits above a dead end. */
export function SignedOut() {
  const t = useAporiaT();
  return (
    <div className="space-y-2">
      <p className="text-base">{t('signedOut.title')}</p>
      <div className="flex flex-wrap gap-x-6">
        <Link to="/aporia/restore" className={linkClass}>{t('signedOut.restore')}</Link>
        <Link to="/login" className={linkClass}>{t('signedOut.login')}</Link>
      </div>
    </div>
  );
}
