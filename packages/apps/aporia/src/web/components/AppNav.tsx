import { Link } from 'react-router-dom';
import { useAporiaT } from '../t';

export type NavTarget = 'home' | 'journal' | 'newSession';

const HREF: Record<NavTarget, string> = { home: '/aporia', journal: '/aporia/journal', newSession: '/aporia/start' };
export const linkClass = 'inline-flex min-h-11 items-center text-base underline';

export function AppNav({ links }: { links: readonly NavTarget[] }) {
  const t = useAporiaT();
  return (
    <nav aria-label={t('nav.label')} className="mb-4 flex flex-wrap gap-x-6">
      {links.map((target) => <Link key={target} to={HREF[target]} className={linkClass}>{t(`nav.${target}`)}</Link>)}
    </nav>
  );
}
