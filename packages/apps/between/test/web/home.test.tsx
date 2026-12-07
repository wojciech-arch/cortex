import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { Home } from '../../src/web/pages/Home';
import { statusOf } from '../../src/web/statusOf';
import { betweenPl } from '../../src/web/locales/pl';
import { json, mount, setupI18n, stubFetch } from './helpers';
import type { DiscussionSummary } from '../../src/web/api';

setupI18n();
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const summary = (over: Partial<DiscussionSummary> = {}): DiscussionSummary => ({
  id: 'd1', topic: 'Zmywanie naczyń', side: 'a', state: 'active', blocked: false, roundN: 1, roundState: 'active',
  mine: 'talking', theirs: 'talking', updatedAt: '2026-12-07T10:00:00.000Z', ...over,
});

describe('Home', () => {
  it('claims the token from the fragment, removes it from the URL and opens the discussion', async () => {
    const spy = stubFetch({ 'POST /invites/claim': () => json({ discussionId: 'd9' }), 'GET /discussions': () => json({ discussions: [] }) });
    mount(<Home />, { path: '/between#t=tok123', route: '/between' });
    await waitFor(() => expect(spy.bodies('POST /invites/claim')).toEqual([{ token: 'tok123', locale: 'pl' }]));
    await waitFor(() => expect(screen.getByTestId('loc').textContent).toBe('/between/d/d9|'));
  });

  it('shows the server message for an own invitation and retries with the same token', async () => {
    let attempt = 0;
    const spy = stubFetch({
      'POST /invites/claim': () => (attempt++ === 0 ? json({ code: 'invite-own', message: 'This is your own invitation; send it to the other person.' }, 403) : json({ discussionId: 'd2' })),
      'GET /discussions': () => json({ discussions: [] }),
    });
    mount(<Home />, { path: '/between#t=tok123', route: '/between' });
    expect((await screen.findByRole('alert')).textContent).toContain('This is your own invitation; send it to the other person.');
    expect(screen.getByTestId('loc').textContent).toBe('/between|');
    fireEvent.click(screen.getByRole('button', { name: betweenPl.home.retry }));
    await waitFor(() => expect(spy.bodies('POST /invites/claim')).toEqual([{ token: 'tok123', locale: 'pl' }, { token: 'tok123', locale: 'pl' }]));
  });

  it('does not claim anything without a token, and lists discussions with a status word', async () => {
    const spy = stubFetch({
      'GET /discussions': () => json({ discussions: [summary(), summary({ id: 'd2', topic: 'Urlop', mine: 'joined' })] }),
    });
    mount(<Home />, { path: '/between', route: '/between' });
    expect(await screen.findByText('Zmywanie naczyń')).toBeTruthy();
    expect(screen.getByText('Urlop')).toBeTruthy();
    expect(spy.calls()).toEqual(['GET /discussions']);
    expect(screen.getByRole('button', { name: betweenPl.home.new })).toBeTruthy();
  });

  it('shows the empty text for a user without discussions', async () => {
    stubFetch({ 'GET /discussions': () => json({ discussions: [] }) });
    mount(<Home />, { path: '/between', route: '/between' });
    expect(await screen.findByText(betweenPl.home.empty)).toBeTruthy();
  });
});

describe('statusOf', () => {
  it('maps a summary to one of the five list statuses', () => {
    expect(statusOf(summary({ mine: 'talking' }))).toBe('yourTurn');
    expect(statusOf(summary({ mine: 'done', theirs: 'invited' }))).toBe('waitingForThem');
    expect(statusOf(summary({ mine: 'done', theirs: 'talking' }))).toBe('waitingForThem');
    expect(statusOf(summary({ roundState: 'revealed', mine: 'done', theirs: 'done' }))).toBe('revealed');
    expect(statusOf(summary({ blocked: true }))).toBe('paused');
    expect(statusOf(summary({ state: 'closed', blocked: true }))).toBe('closed');
    expect(statusOf(summary({ roundState: 'revealing', mine: 'done', theirs: 'done' }))).toBe('writing');
  });
});
