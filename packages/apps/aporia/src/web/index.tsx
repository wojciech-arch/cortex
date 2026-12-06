import '@fontsource/lato/400.css';
import './aporia.css';
import { Outlet } from 'react-router-dom';
import type { AppWeb } from '@cortex/platform-ui';
import { CardsAdmin } from './admin/CardsAdmin';
import { RulesAdmin } from './admin/RulesAdmin';
import { SettingsAdmin } from './admin/SettingsAdmin';
import { SpreadsAdmin } from './admin/SpreadsAdmin';
import { StatsAdmin } from './admin/StatsAdmin';
import { HeaderActions } from './components/HeaderActions';
import { Home } from './pages/Home';
import { Journal } from './pages/Journal';
import { JournalEntry } from './pages/JournalEntry';
import { SessionPage } from './pages/SessionPage';
import { Start } from './pages/Start';
import { WelcomeNotice } from './pages/WelcomeNotice';

const appWeb: AppWeb = {
  routes: [{
    element: <Outlet />,
    children: [
      { index: true, element: <Home /> },
      { path: 'start', element: <Start /> },
      { path: 's/:id', element: <SessionPage /> },
      { path: 'journal', element: <Journal /> },
      { path: 'journal/:id', element: <JournalEntry /> },
    ],
  }],
  adminRoutes: [
    { path: 'cards', label: { pl: 'Karty', en: 'Cards' }, element: <CardsAdmin /> },
    { path: 'rules', label: { pl: 'Zasady', en: 'Rules' }, element: <RulesAdmin /> },
    { path: 'spreads', label: { pl: 'Rozkłady', en: 'Spreads' }, element: <SpreadsAdmin /> },
    { path: 'settings', label: { pl: 'Ustawienia', en: 'Settings' }, element: <SettingsAdmin /> },
    { path: 'stats', label: { pl: 'Statystyki', en: 'Stats' }, element: <StatsAdmin /> },
  ],
  locales: {
    pl: () => import('./locales/pl').then((m) => m.aporiaPl),
    en: () => import('./locales/en').then((m) => m.aporiaEn),
  },
  welcomeNotice: WelcomeNotice,
  themeClass: 'aporia-theme',
  brand: 'APORIA',
  HeaderActions,
};

export default appWeb;
