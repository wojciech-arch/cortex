import { Suspense, lazy, useMemo, useState } from 'react';
import { useLocation, useParams, useRoutes } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { isLocale } from '@cortex/platform-core';
import { addAppNamespace, useCommonT } from '@cortex/platform-i18n';
import { Button, ErrorBoundary, Page, type AppWeb } from '@cortex/platform-ui';

type Loader = () => Promise<{ default: AppWeb }>;

function AppRoutes({ appWeb }: { appWeb: AppWeb }) {
  return useRoutes(appWeb.routes);
}

export function AppHost({ apps }: { apps: Readonly<Record<string, Loader>> }) {
  const { slug = '' } = useParams();
  const t = useCommonT();
  const { i18n } = useTranslation();
  const { pathname } = useLocation();
  const [attempt, setAttempt] = useState(0);
  const loader = apps[slug];
  // Language switches are handled by setLocale, which reloads registered namespaces; the lazy must not depend on the language or the app would remount.
  const Lazy = useMemo(() => (loader ? lazy(async () => {
    const mod = await loader();
    await addAppNamespace(slug, mod.default.locales, isLocale(i18n.language) ? i18n.language : 'pl');
    return { default: () => <AppRoutes appWeb={mod.default} /> };
  }) : null), [loader, slug, attempt]);

  if (!Lazy) return <Page><p>{t('errors.notFound', { slug })}</p></Page>;
  return (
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
  );
}
