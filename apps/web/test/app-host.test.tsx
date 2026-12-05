import { useState } from 'react';
import { afterEach, describe, expect, it, vi, beforeAll } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { Link, MemoryRouter, Outlet, Route, Routes } from 'react-router-dom';
import { initI18n } from '@cortex/platform-i18n';
import type { AppWeb } from '@cortex/platform-ui';
import { AppHost } from '../src/pages/AppHost';

beforeAll(async () => { await initI18n('pl'); });
afterEach(cleanup);

function Boom(): JSX.Element { throw new Error('kaput'); }
function Counter() {
  const [n, setN] = useState(0);
  return <div><button onClick={() => setN(n + 1)}>count {n}</button><Link to="/demo/stateful/b">go b</Link><Outlet /></div>;
}
const appWeb: AppWeb = {
  routes: [
    { path: 'stateful', element: <Counter />, children: [{ path: 'a', element: <p>child a</p> }, { path: 'b', element: <p>child b</p> }] },
    { path: '/', element: <div><p>home</p><Link to="/demo/boom">go boom</Link></div> },
    { path: 'boom', element: <div><Boom /></div> },
    { path: 'other', element: <p>other</p> },
  ],
  adminRoutes: [],
  locales: { pl: async () => ({}), en: async () => ({}) },
};

const future = { v7_startTransition: true, v7_relativeSplatPath: true } as const;
const renderAt = (path: string) => render(
  <MemoryRouter initialEntries={[path]} future={future}>
    <Routes>
      <Route path="/:slug/*" element={<AppHost apps={{ demo: async () => ({ default: appWeb }) }} />} />
    </Routes>
    <Link to="/demo/other">leave</Link>
  </MemoryRouter>,
);

describe('AppHost', () => {
  it('lazy-loads the app and renders its route', async () => {
    renderAt('/demo');
    expect(await screen.findByText('home')).toBeTruthy();
  });
  it('contains a crashing app route without leaking the error message', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    renderAt('/demo/boom');
    expect(await screen.findByText(/Ta aplikacja napotkała błąd/)).toBeTruthy();
    expect(screen.queryByText(/kaput/)).toBeNull();
  });
  it('clears the crash when the user navigates to another screen', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    renderAt('/demo/boom');
    await screen.findByText(/Ta aplikacja napotkała błąd/);
    screen.getByText('leave').click();
    expect(await screen.findByText('other')).toBeTruthy();
  });
  it('keeps app layout state across navigation inside the app', async () => {
    renderAt('/demo/stateful/a');
    fireEvent.click(await screen.findByText('count 0'));
    expect(screen.getByText('count 1')).toBeTruthy();
    fireEvent.click(screen.getByText('go b'));
    expect(await screen.findByText('child b')).toBeTruthy();
    expect(screen.getByText('count 1')).toBeTruthy();
  });
  it('offers a retry on the crash fallback that re-renders the app', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    renderAt('/demo/boom');
    fireEvent.click(await screen.findByRole('button', { name: /Spróbuj ponownie/ }));
    expect(await screen.findByText(/Ta aplikacja napotkała błąd/)).toBeTruthy();
  });
  it('unknown slug shows not found', async () => {
    renderAt('/nope');
    expect(await screen.findByText(/nope/)).toBeTruthy();
  });
});
