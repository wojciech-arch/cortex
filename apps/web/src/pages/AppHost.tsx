import { Suspense, lazy, useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useParams, useRoutes } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useQuery } from '@tanstack/react-query';
import { isLocale } from '@cortex/platform-core';
import { addAppNamespace, useCommonT } from '@cortex/platform-i18n';
import { AppChromeContext, Button, ErrorBoundary, Page, useAppChrome, useChromeTheme, type AppWeb } from '@cortex/platform-ui';
import { useMe } from '../useMe';
import { fetchCatalogue, isAppAdmin } from './Catalogue';

type Loader = () => Promise<{ default: AppWeb }>;

function AppRoutes({ appWeb }: { appWeb: AppWeb }) {
  const { setThemeClass } = useChromeTheme();
  const { slug, isAdmin } = useAppChrome();
  const routes = useRoutes(appWeb.routes);
  useEffect(() => {
    setThemeClass(appWeb.themeClass ?? null);
    return () => setThemeClass(null);
  }, [appWeb, setThemeClass]);
  return (
    <>
      {isAdmin && !appWeb.ownNav ? <AdminBar slug={slug} /> : null}
      {routes}
    </>
  );
}

function AdminBar({ slug }: { slug: string }) {
  const t = useCommonT();
  return (
    <div className="flex justify-end px-1 pt-1">
      <Link to={`/${slug}/admin`} className="inline-flex min-h-11 min-w-11 items-center justify-center px-3 text-sm text-stone-600 underline hover:text-stone-900 focus-visible:outline focus-visible:outline-2">{t('nav.admin')}</Link>
    </div>
  );
}

export function AppHost({ apps }: { apps: Readonly<Record<string, Loader>> }) {
  const { slug = '' } = useParams();
  const t = useCommonT();
  const { i18n } = useTranslation();
  const { pathname } = useLocation();
  const [attempt, setAttempt] = useState(0);
  const signedIn = Boolean(useMe().data);
  const catalogue = useQuery({ queryKey: ['catalogue'], queryFn: fetchCatalogue, enabled: signedIn });
  const showAdmin = isAppAdmin(catalogue.data?.apps.find((a) => a.slug === slug)?.role);
  const loader = apps[slug];
  // Language switches are handled by setLocale, which reloads registered namespaces; the lazy must not depend on the language or the app would remount.
  const Lazy = useMemo(() => (loader ? lazy(async () => {
    const mod = await loader();
    await addAppNamespace(slug, mod.default.locales, isLocale(i18n.language) ? i18n.language : 'pl');
    return { default: () => <AppRoutes appWeb={mod.default} /> };
  }) : null), [loader, slug, attempt]);

  if (!Lazy) return <Page><p>{t('errors.notFound', { slug })}</p></Page>;
  const chrome = { slug, isAdmin: showAdmin };
  return (
    <AppChromeContext.Provider value={chrome}>
    <ErrorBoundary
      resetKey={`${pathname}#${attempt}`}
      fallback={() => (
        <Page>
          <p role="alert" className="mb-4">{t('errors.appFailed')}</p>
          <Button variant="secondary" onClick={() => setAttempt((n) => n + 1)}>{t('errors.retry')}</Button>
        </Page>
      )}
    >
      <Suspense fallback={<Page><p aria-busy="true">…</p></Page>}>
        <Lazy />
      </Suspense>
    </ErrorBoundary>
    </AppChromeContext.Provider>
  );
}
