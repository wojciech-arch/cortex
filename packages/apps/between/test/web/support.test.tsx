import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen } from '@testing-library/react';
import { DiscussionPage } from '../../src/web/pages/DiscussionPage';
import { Talk } from '../../src/web/components/Talk';
import { Reveal } from '../../src/web/components/Reveal';
import { betweenPl } from '../../src/web/locales/pl';
import { json, mount, msg, round, setupI18n, stubFetch, view } from './helpers';
import type { DiscussionView } from '../../src/web/api';

setupI18n();
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const VIOLENCE = '800 120 002 — Niebieska Linia, pomoc dla osób doznających przemocy domowej';
const page = (v: DiscussionView) => {
  stubFetch({ 'GET /discussions/d1': () => json(v) });
  mount(<DiscussionPage />, { path: '/between/d/d1', route: '/between/d/:id' });
};

describe('support versus paused', () => {
  it('gives the person who disclosed the support lines and a close button', async () => {
    page(view({ blocked: true, disclosedBySelf: true, rounds: [round({ state: 'blocked' })] }));
    expect(await screen.findByText(VIOLENCE)).toBeTruthy();
    expect(screen.getByText(/116 123/)).toBeTruthy();
    expect(screen.getByRole('button', { name: betweenPl.support.close })).toBeTruthy();
  });

  it('gives the other person the paused text only, with no support text in the DOM', async () => {
    page(view({ blocked: true, disclosedBySelf: false, rounds: [round({ state: 'blocked' })] }));
    expect(await screen.findByText(betweenPl.paused.body)).toBeTruthy();
    for (const needle of ['800 120 002', 'Niebieska', '116 123', '800 70 2222', betweenPl.support.title, betweenPl.support.body]) {
      expect(document.body.textContent).not.toContain(needle);
    }
    expect(screen.queryByRole('button', { name: betweenPl.support.close })).toBeNull();
  });

  it('keeps the support lines for the discloser after the discussion was closed, but without a close button', async () => {
    page(view({ state: 'closed', blocked: true, disclosedBySelf: true, rounds: [round({ state: 'blocked' })] }));
    expect(await screen.findByText(betweenPl.closed.body)).toBeTruthy();
    expect(screen.getByText(VIOLENCE)).toBeTruthy();
    expect(screen.queryByRole('button', { name: betweenPl.support.close })).toBeNull();
  });

  it('shows the closed text without support text to the other side', async () => {
    page(view({ state: 'closed', blocked: true, disclosedBySelf: false, rounds: [round({ state: 'blocked' })] }));
    expect(await screen.findByText(betweenPl.closed.body)).toBeTruthy();
    expect(document.body.textContent).not.toContain('800 120 002');
  });
});

describe('DiscussionPage views', () => {
  it('shows the writing text while the story is generated, and the failure text once storyFailed', async () => {
    page(view({ mine: 'done', theirs: 'done', rounds: [round({ state: 'revealing' })] }));
    expect(await screen.findByText(betweenPl.reveal.writing)).toBeTruthy();
    cleanup();
    page(view({ mine: 'done', theirs: 'done', rounds: [round({ state: 'revealing', storyFailed: true })] }));
    expect(await screen.findByText(betweenPl.reveal.failed)).toBeTruthy();
    expect(screen.queryByText(betweenPl.reveal.writing)).toBeNull();
  });

  it('shows the invite box to side a while the other person has not joined, and never to side b', async () => {
    stubFetch({ 'GET /discussions/d1': () => json(view({ theirs: 'invited' })), 'GET /discussions/d1/invite': () => json({ url: 'https://example.test/between#t=INVITEINVITE' }) });
    mount(<DiscussionPage />, { path: '/between/d/d1', route: '/between/d/:id' });
    expect(await screen.findByDisplayValue('https://example.test/between#t=INVITEINVITE')).toBeTruthy();
    cleanup();
    const spy = stubFetch({ 'GET /discussions/d1': () => json(view({ side: 'b', theirs: 'invited' })) });
    mount(<DiscussionPage />, { path: '/between/d/d1', route: '/between/d/:id' });
    await screen.findByText('Zmywanie naczyń');
    expect(spy.calls()).toEqual(['GET /discussions/d1']);
  });

  it('keeps the links to earlier revealed rounds on a paused discussion', async () => {
    const earlier = round({ id: 'r1', n: 1, state: 'revealed', story: { pl: { shared: ['Wspólne.'], differing: [], oneSided: [], feelings: { a: [], b: [] } } } });
    page(view({ blocked: true, rounds: [earlier, round({ id: 'r2', n: 2, state: 'blocked' })] }));
    expect(await screen.findByText(betweenPl.paused.body)).toBeTruthy();
    expect(screen.getByRole('button', { name: betweenPl.reveal.round.replace('{{n}}', '1') })).toBeTruthy();
  });

  it('lists revealed earlier rounds as links while a later round is talking', async () => {
    const earlier = round({ id: 'r1', n: 1, state: 'revealed', story: { pl: { shared: ['Wspólne.'], differing: [], oneSided: [], feelings: { a: [], b: [] } } } });
    page(view({ rounds: [earlier, round({ id: 'r2', n: 2 })] }));
    const link = await screen.findByRole('button', { name: betweenPl.reveal.round.replace('{{n}}', '1') });
    expect(link).toBeTruthy();
  });
});

describe('mobile layout', () => {
  it('gives every button in Talk and Reveal the 44 px target class', () => {
    stubFetch({});
    const talking = view({ closingAsked: true, rounds: [round({ messages: [msg(1, 'a', 'user', 'x')] })] });
    mount(<Talk view={talking} />);
    expect(screen.getAllByRole('button').every((b) => b.className.includes('min-h-11'))).toBe(true);
    cleanup();
    const revealed = round({ state: 'revealed', story: { pl: { shared: ['s'], differing: [{ topic: 't', a: 'a', b: 'b' }], oneSided: [], feelings: { a: ['x'], b: ['y'] } } }, messages: [msg(1, 'a', 'user', 'm')] });
    mount(<Reveal view={view({ rounds: [revealed] })} round={revealed} canContinue />);
    expect(screen.getAllByRole('button').every((b) => b.className.includes('min-h-11'))).toBe(true);
    expect(screen.getAllByRole('tab').every((b) => b.className.includes('min-h-11'))).toBe(true);
  });
});
