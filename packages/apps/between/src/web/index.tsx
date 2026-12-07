import type { AppWeb } from '@cortex/platform-ui';
const appWeb: AppWeb = {
  routes: [], adminRoutes: [],
  locales: { pl: () => import('./locales/pl').then((m) => m.betweenPl), en: () => import('./locales/en').then((m) => m.betweenEn) },
  acceptsJoinToken: true,
  brand: 'Między słowami',
};
export default appWeb;
