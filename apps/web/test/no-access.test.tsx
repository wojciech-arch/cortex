import { afterEach, beforeAll, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { initI18n } from '@cortex/platform-i18n';
import { NoAccess } from '../src/pages/NoAccess';

beforeAll(async () => { await initI18n('pl'); });
afterEach(cleanup);

it('gives every link on the no-access page a 44 px target', () => {
  render(<MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}><NoAccess appSlugs={['aporia']} /></MemoryRouter>);
  const links = screen.getAllByRole('link');
  expect(links.map((l) => l.textContent)).toContain('Zaloguj się e-mailem i hasłem');
  for (const link of links) expect(link.className.split(' ')).toEqual(expect.arrayContaining(['inline-flex', 'min-h-11', 'items-center']));
});
