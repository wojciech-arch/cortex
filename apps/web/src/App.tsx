import { Navigate, Route, Routes } from 'react-router-dom';
import { AdminShell } from './admin/AdminShell';
import { Catalogue } from './pages/Catalogue';
import { AppHost } from './pages/AppHost';
import { Login } from './pages/Login';
import { NoAccess } from './pages/NoAccess';
import { Restore } from './pages/Restore';
import { Welcome } from './pages/Welcome';
import { webApps } from './registry.generated';
import { useMe } from './useMe';

export function App() {
  const me = useMe();
  if (me.isLoading) return null;
  const signedIn = Boolean(me.data);
  return (
    <Routes>
      <Route path="/" element={signedIn ? <Catalogue /> : <Navigate to="/no-access" replace />} />
      <Route path="/login" element={<Login />} />
      <Route path="/no-access" element={<NoAccess />} />
      <Route path="/:slug/welcome" element={<Welcome apps={webApps} />} />
      <Route path="/:slug/restore" element={<Restore />} />
      <Route path="/:slug/admin/*" element={signedIn ? <AdminShell apps={webApps} /> : <Navigate to="/login" replace />} />
      <Route path="/:slug/*" element={<AppHost apps={webApps} />} />
    </Routes>
  );
}
