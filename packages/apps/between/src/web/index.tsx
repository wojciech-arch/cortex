import './between.css';
import { Outlet } from 'react-router-dom';
import type { AppWeb } from '@cortex/platform-ui';
import { StatsAdmin } from './admin/StatsAdmin';
import { DiscussionPage } from './pages/DiscussionPage';
import { Home } from './pages/Home';
import { NewDiscussion } from './pages/NewDiscussion';

const appWeb: AppWeb = {
  routes: [{
    element: <Outlet />,
    children: [
      { index: true, element: <Home /> },
      { path: 'new', element: <NewDiscussion /> },
      { path: 'd/:id', element: <DiscussionPage /> },
    ],
  }],
  adminRoutes: [{ path: 'stats', label: { pl: 'Statystyki', en: 'Stats' }, element: <StatsAdmin /> }],
  locales: { pl: () => import('./locales/pl').then((m) => m.betweenPl), en: () => import('./locales/en').then((m) => m.betweenEn) },
  themeClass: 'between-theme',
  acceptsJoinToken: true,
  brand: 'Między słowami',
};
export default appWeb;
