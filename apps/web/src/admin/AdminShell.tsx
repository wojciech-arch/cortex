import { Suspense, lazy, useMemo } from 'react';
import { Navigate, NavLink, Route, Routes, useLocation, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useQuery } from '@tanstack/react-query';
import { isLocale, type Locale } from '@cortex/platform-core';
import { addAppNamespace, useCommonT } from '@cortex/platform-i18n';
import { ApiError, Button, ErrorBoundary, Page, type AppWeb } from '@cortex/platform-ui';
import { errorText } from '../errorText';
import { AiPanel } from './AiPanel';
import { LinksPanel } from './LinksPanel';
import { fetchMembers, MembersPanel, membersKey } from './MembersPanel';
import { PromptsPanel } from './PromptsPanel';

type Loader = () => Promise<{ default: AppWeb }>;

const navLink = 'rounded px-3 py-1 text-sm aria-[current=page]:bg-stone-900 aria-[current=page]:text-white';

function AdminLayout({ slug, extra }: { slug: string; extra: AppWeb['adminRoutes'] }) {
  const base = `/${slug}/admin`;
  const t = useCommonT();
  const { i18n } = useTranslation();
  const { pathname } = useLocation();
  const locale: Locale = isLocale(i18n.language) ? i18n.language : 'pl';
  return (
    <Page title={`${slug} · ${t('nav.admin')}`}>
      <nav className="mb-6 flex flex-wrap gap-2" aria-label={t('nav.admin')}>
        <NavLink end to={base} className={navLink}>{t('admin.members')}</NavLink>
        <NavLink to={`${base}/links`} className={navLink}>{t('admin.links')}</NavLink>
        <NavLink to={`${base}/ai`} className={navLink}>{t('admin.ai')}</NavLink>
        <NavLink to={`${base}/prompts`} className={navLink}>{t('admin.prompts')}</NavLink>
        {extra.map((r) => <NavLink key={r.path} to={`${base}/${r.path}`} className={navLink}>{r.label[locale]}</NavLink>)}
      </nav>
      <ErrorBoundary resetKey={pathname} fallback={() => <p role="alert">{t('errors.appFailed')}</p>}>
        <Routes>
          <Route index element={<MembersPanel slug={slug} />} />
          <Route path="links" element={<LinksPanel slug={slug} />} />
          <Route path="ai" element={<AiPanel slug={slug} />} />
          <Route path="prompts" element={<PromptsPanel slug={slug} />} />
          {extra.map((r) => <Route key={r.path} path={`${r.path}/*`} element={r.element} />)}
        </Routes>
      </ErrorBoundary>
    </Page>
  );
}

function AdminApp({ slug, loader }: { slug: string; loader: Loader }) {
  const { i18n } = useTranslation();
  // The lazy must not depend on the language: a switch would remount the panels and drop unsaved drafts. setLocale reloads registered namespaces.
  const Lazy = useMemo(() => lazy(async () => {
    const mod = await loader();
    await addAppNamespace(slug, mod.default.locales, isLocale(i18n.language) ? i18n.language : 'pl');
    return { default: () => <AdminLayout slug={slug} extra={mod.default.adminRoutes} /> };
  }), [loader, slug]);
  return <Suspense fallback={null}><Lazy /></Suspense>;
}

export function AdminShell({ apps }: { apps: Readonly<Record<string, Loader>> }) {
  const { slug = '' } = useParams();
  const t = useCommonT();
  const { pathname } = useLocation();
  const loader = apps[slug];
  const access = useQuery({ queryKey: membersKey(slug), queryFn: () => fetchMembers(slug), enabled: Boolean(loader) });

  if (!loader) return <Page><p>{t('errors.notFound', { slug })}</p></Page>;
  if (access.isPending) return null;
  const denied = access.error instanceof ApiError ? access.error.status : null;
  if (denied === 401) return <Navigate to="/login" replace />;
  if (denied === 403) return <Page><p role="alert">{t('errors.noAdminAccess')}</p></Page>;
  // A transient refetch failure must not unmount panels and drop unsaved drafts.
  if (access.error && !access.data) {
    return (
      <Page>
        <p role="alert" className="mb-4">{errorText(t, access.error)}</p>
        <Button variant="secondary" onClick={() => void access.refetch()}>{t('errors.retry')}</Button>
      </Page>
    );
  }
  return (
    <ErrorBoundary resetKey={pathname} fallback={() => <Page><p role="alert">{t('errors.appFailed')}</p></Page>}>
      <AdminApp slug={slug} loader={loader} />
    </ErrorBoundary>
  );
}
