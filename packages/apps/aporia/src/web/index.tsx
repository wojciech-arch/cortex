import type { AppWeb } from '@cortex/platform-ui';
import { CardsAdmin } from './admin/CardsAdmin';
import { SettingsAdmin } from './admin/SettingsAdmin';
import { SpreadsAdmin } from './admin/SpreadsAdmin';
import { StatsAdmin } from './admin/StatsAdmin';
import { Home } from './pages/Home';
import { Journal } from './pages/Journal';
import { JournalEntry } from './pages/JournalEntry';
import { SessionPage } from './pages/SessionPage';
import { Start } from './pages/Start';
import { WelcomeNotice } from './pages/WelcomeNotice';

const appWeb: AppWeb = {
  routes: [
    { index: true, element: <Home /> },
    { path: 'start', element: <Start /> },
    { path: 's/:id', element: <SessionPage /> },
    { path: 'journal', element: <Journal /> },
    { path: 'journal/:id', element: <JournalEntry /> },
  ],
  adminRoutes: [
    { path: 'cards', label: { pl: 'Karty', en: 'Cards' }, element: <CardsAdmin /> },
    { path: 'spreads', label: { pl: 'Rozkłady', en: 'Spreads' }, element: <SpreadsAdmin /> },
    { path: 'settings', label: { pl: 'Ustawienia', en: 'Settings' }, element: <SettingsAdmin /> },
    { path: 'stats', label: { pl: 'Statystyki', en: 'Stats' }, element: <StatsAdmin /> },
  ],
  locales: {
    pl: () => import('./locales/pl').then((m) => m.aporiaPl),
    en: () => import('./locales/en').then((m) => m.aporiaEn),
  },
  welcomeNotice: WelcomeNotice,
};

export default appWeb;
