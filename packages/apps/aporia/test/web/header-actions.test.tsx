import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { initI18n, addAppNamespace } from '@cortex/platform-i18n';
import { aporiaPl } from '../../src/web/locales/pl';
import { aporiaEn } from '../../src/web/locales/en';
import { HeaderActions } from '../../src/web/components/HeaderActions';

beforeAll(async () => {
  await initI18n('pl');
  await addAppNamespace('aporia', { pl: async () => aporiaPl, en: async () => aporiaEn }, 'pl');
});
afterEach(cleanup);

const mount = (path = '/aporia') => render(
  <MemoryRouter initialEntries={[path]} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}><HeaderActions /></MemoryRouter>,
);

describe('HeaderActions', () => {
  it('links Nowa sesja to the start page as the primary button', () => {
    mount();
    const link = screen.getByRole('link', { name: 'Nowa sesja' });
    expect(link.getAttribute('href')).toBe('/aporia/start');
    expect(link.className).toContain('--ui-primary-bg');
    expect(link.className).toMatch(/(^|\s)min-h-11(\s|$)/);
  });

  it('shows Dziennik as an icon only, named by aria-label and title, at 44 px', () => {
    mount();
    const link = screen.getByRole('link', { name: 'Dziennik' });
    expect(link.getAttribute('href')).toBe('/aporia/journal');
    expect(link.textContent).toBe('');
    expect(link.getAttribute('title')).toBe('Dziennik');
    expect(link.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
    expect(link.className).toMatch(/(^|\s)min-h-11(\s|$)/);
    expect(link.className).toMatch(/(^|\s)min-w-11(\s|$)/);
  });

  it('marks the link of the current route with aria-current', () => {
    mount('/aporia/journal');
    expect(screen.getByRole('link', { name: 'Dziennik' }).getAttribute('aria-current')).toBe('page');
    expect(screen.getByRole('link', { name: 'Nowa sesja' }).getAttribute('aria-current')).toBeNull();
    cleanup();
    mount('/aporia/start');
    expect(screen.getByRole('link', { name: 'Nowa sesja' }).getAttribute('aria-current')).toBe('page');
  });
});
