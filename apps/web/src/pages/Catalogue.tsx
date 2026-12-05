import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { isLocale, type Locale } from '@cortex/platform-core';
import { apiFetch, Page } from '@cortex/platform-ui';
import { useCommonT } from '@cortex/platform-i18n';
import { errorText } from '../errorText';

export interface Tile { slug: string; name: Record<Locale, string>; description: Record<Locale, string>; icon: string; role: string }

export const isAppAdmin = (role: string | null | undefined): boolean => role === 'owner' || role === 'admin';

export const fetchCatalogue = () => apiFetch<{ apps: Tile[] }>('/api/catalogue');

export function Catalogue() {
  const t = useCommonT();
  const { i18n } = useTranslation();
  const locale: Locale = isLocale(i18n.language) ? i18n.language : 'pl';
  const q = useQuery({ queryKey: ['catalogue'], queryFn: fetchCatalogue });
  if (q.isError) return <Page><p role="alert">{errorText(t, q.error)}</p></Page>;
  return (
    <Page title={t('nav.catalogue')}>
      <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        {(q.data?.apps ?? []).map((a) => (
          <li key={a.slug}>
            <Link to={`/${a.slug}`} className="block rounded-lg border border-stone-300 bg-white p-5 hover:border-stone-500 focus-visible:outline focus-visible:outline-2">
              <img src={a.icon} alt="" className="mb-3 h-10 w-10" />
              <span className="block font-serif text-xl">{a.name[locale]}</span>
              <span className="block text-sm text-stone-600">{a.description[locale]}</span>
            </Link>
            {isAppAdmin(a.role) && (
              <Link to={`/${a.slug}/admin`} className="mt-1 inline-flex min-h-11 min-w-11 items-center px-3 text-sm text-stone-600 underline hover:text-stone-900 focus-visible:outline focus-visible:outline-2">
                {t('nav.admin')}
              </Link>
            )}
          </li>
        ))}
      </ul>
    </Page>
  );
}
