import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { initI18n, addAppNamespace } from '@cortex/platform-i18n';
import { AppChromeContext } from '@cortex/platform-ui';
import { aporiaPl } from '../../src/web/locales/pl';
import { aporiaEn } from '../../src/web/locales/en';
import { AppNav } from '../../src/web/components/AppNav';

beforeAll(async () => {
  await initI18n('pl');
  await addAppNamespace('aporia', { pl: async () => aporiaPl, en: async () => aporiaEn }, 'pl');
});
afterEach(cleanup);

const mount = (isAdmin: boolean) => render(
  <AppChromeContext.Provider value={{ slug: 'aporia', isAdmin }}>
    <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}><AppNav /></MemoryRouter>
  </AppChromeContext.Provider>,
);

describe('AppNav', () => {
  it('shows a member the app name, Nowa sesja and Dziennik, but not Administracja', () => {
    mount(false);
    expect(screen.getAllByRole('navigation')).toHaveLength(1);
    expect(screen.getByRole('link', { name: 'APORIA' }).getAttribute('href')).toBe('/aporia');
    expect(screen.getByRole('link', { name: 'Nowa sesja' }).getAttribute('href')).toBe('/aporia/start');
    expect(screen.getByRole('link', { name: 'Dziennik' }).getAttribute('href')).toBe('/aporia/journal');
    expect(screen.queryByRole('link', { name: 'Administracja' })).toBeNull();
  });

  it('shows an admin the Administracja link as well', () => {
    mount(true);
    expect(screen.getByRole('link', { name: 'Administracja' }).getAttribute('href')).toBe('/aporia/admin');
  });

  it('keeps every link a 44 px touch target and styles Nowa sesja as the primary button', () => {
    mount(true);
    for (const link of screen.getAllByRole('link')) expect(link.className).toMatch(/(^|\s)min-h-11(\s|$)/);
    expect(screen.getByRole('link', { name: 'Nowa sesja' }).className).toContain('--ui-primary-bg');
  });
});
