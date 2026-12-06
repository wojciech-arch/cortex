import { useMemo, useState } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { ApiError, Button, ChromeThemeContext, ErrorBoundary, Page, type HeaderApp } from '@cortex/platform-ui';
import { useCommonT } from '@cortex/platform-i18n';
import { AdminShell } from './admin/AdminShell';
import { ChromeFrame } from './ChromeFrame';
import { errorText } from './errorText';
import { Header } from './Header';
import { Catalogue } from './pages/Catalogue';
import { AppHost } from './pages/AppHost';
import { Login } from './pages/Login';
import { NoAccess } from './pages/NoAccess';
import { Restore } from './pages/Restore';
import { Welcome } from './pages/Welcome';
import { webApps } from './registry.generated';
import { useMe } from './useMe';

function CatalogueEntry() {
  const { data } = useMe();
  return data ? <Catalogue /> : <Navigate to="/no-access" replace />;
}

export function App() {
  const t = useCommonT();
  const me = useMe();
  const [themeClass, setThemeClass] = useState<string | null>(null);
  const [headerApp, setHeaderApp] = useState<HeaderApp | null>(null);
  const chromeTheme = useMemo(() => ({ themeClass, setThemeClass, headerApp, setHeaderApp }), [themeClass, headerApp]);
  if (me.isLoading) return null;
  const signedOut = me.error instanceof ApiError && (me.error.code === 'signed-out' || me.error.status === 401);
  if (me.isError && !signedOut) {
    return (
      <Page>
        <p role="alert" className="mb-4">{errorText(t, me.error)}</p>
        <Button onClick={() => void me.refetch()}>{t('errors.retry')}</Button>
      </Page>
    );
  }
  const signedIn = Boolean(me.data);
  return (
    <ErrorBoundary fallback={() => <Page><p role="alert">{t('errors.generic')}</p></Page>}>
      <ChromeThemeContext.Provider value={chromeTheme}>
        <ChromeFrame>
          <Header />
          <Routes>
            <Route path="/" element={<CatalogueEntry />} />
            <Route path="/login" element={<Login />} />
            <Route path="/no-access" element={<NoAccess appSlugs={Object.keys(webApps)} />} />
            <Route path="/:slug/welcome" element={<Welcome apps={webApps} />} />
            <Route path="/:slug/restore" element={<Restore apps={webApps} />} />
            <Route path="/:slug/admin/*" element={signedIn ? <AdminShell apps={webApps} /> : <Navigate to="/login" replace />} />
            <Route path="/:slug/*" element={<AppHost apps={webApps} />} />
          </Routes>
        </ChromeFrame>
      </ChromeThemeContext.Provider>
    </ErrorBoundary>
  );
}
