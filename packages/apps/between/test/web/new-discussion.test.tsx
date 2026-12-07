import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen } from '@testing-library/react';
import { NewDiscussion } from '../../src/web/pages/NewDiscussion';
import { InviteBox } from '../../src/web/components/InviteBox';
import { betweenPl } from '../../src/web/locales/pl';
import { json, mount, setupI18n, stubFetch } from './helpers';

setupI18n();
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.useRealTimers(); });

const URL_ = 'https://example.test/between#t=abcdefghijkl';
const stubClipboard = (writeText: (t: string) => Promise<void>) => Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
const topicBox = () => screen.getByRole('textbox', { name: betweenPl.new.topicLabel }) as HTMLTextAreaElement;

describe('NewDiscussion', () => {
  it('suggests a neutral wording, replaces the topic on Use this, and keeps mine on Keep mine', async () => {
    stubFetch({ 'POST /topic-suggestion': () => json({ suggestion: 'Podział obowiązków domowych' }) });
    mount(<NewDiscussion />);
    fireEvent.change(topicBox(), { target: { value: 'Ona nigdy nie sprząta' } });
    fireEvent.click(screen.getByRole('button', { name: betweenPl.new.suggest }));
    expect(await screen.findByText('Podział obowiązków domowych')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: betweenPl.new.keepMine }));
    expect(topicBox().value).toBe('Ona nigdy nie sprząta');
    expect(screen.queryByText('Podział obowiązków domowych')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: betweenPl.new.suggest }));
    fireEvent.click(await screen.findByRole('button', { name: betweenPl.new.useSuggestion }));
    expect(topicBox().value).toBe('Podział obowiązków domowych');
  });

  it('says the AI is unavailable without claiming anything was saved', async () => {
    stubFetch({ 'POST /topic-suggestion': () => json({ code: 'ai-unavailable', message: 'SERVER TEXT, your answer is saved' }, 503) });
    mount(<NewDiscussion />);
    fireEvent.change(topicBox(), { target: { value: 'Zmywanie naczyń' } });
    fireEvent.click(screen.getByRole('button', { name: betweenPl.new.suggest }));
    expect((await screen.findByRole('alert')).textContent).toBe(betweenPl.errors.aiUnavailable);
  });

  it('renders the crisis screen when the topic suggestion reports a crisis', async () => {
    stubFetch({ 'POST /topic-suggestion': () => json({ crisis: true }) });
    mount(<NewDiscussion />);
    fireEvent.change(topicBox(), { target: { value: 'Nie chcę już żyć' } });
    fireEvent.click(screen.getByRole('button', { name: betweenPl.new.suggest }));
    expect(await screen.findByText(/116 123/)).toBeTruthy();
  });

  it('creates the discussion, shows the invitation and copies the link during the click', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    stubClipboard(writeText);
    const spy = stubFetch({ 'POST /discussions': () => json({ id: 'd5', inviteUrl: URL_ }, 201) });
    mount(<NewDiscussion />);
    expect((screen.getByRole('button', { name: betweenPl.new.create }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(topicBox(), { target: { value: 'Podział obowiązków' } });
    expect(screen.getByText('18 / 200')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: betweenPl.new.create }));
    expect(await screen.findByDisplayValue(URL_)).toBeTruthy();
    expect(spy.bodies('POST /discussions')).toEqual([{ topic: 'Podział obowiązków', locale: 'pl' }]);
    fireEvent.click(screen.getByRole('button', { name: betweenPl.invite.copy }));
    expect(writeText).toHaveBeenCalledWith(URL_);
    expect(await screen.findByText(betweenPl.invite.copied)).toBeTruthy();
  });
});

describe('InviteBox', () => {
  it('falls back to execCommand when the clipboard API is missing, and reports a failure when both fail', async () => {
    Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true });
    const exec = vi.fn().mockReturnValue(true);
    Object.defineProperty(document, 'execCommand', { value: exec, configurable: true });
    stubFetch({});
    mount(<InviteBox discussionId="d1" initialUrl={URL_} />);
    fireEvent.click(screen.getByRole('button', { name: betweenPl.invite.copy }));
    expect(exec).toHaveBeenCalledWith('copy');
    expect(await screen.findByText(betweenPl.invite.copied)).toBeTruthy();
    exec.mockReturnValue(false);
    cleanup();
    mount(<InviteBox discussionId="d1" initialUrl={URL_} />);
    fireEvent.click(screen.getByRole('button', { name: betweenPl.invite.copy }));
    expect((await screen.findByRole('alert')).textContent).toBe(betweenPl.invite.copyFailed);
  });

  it('asks before making a new link, then replaces the shown one', async () => {
    const spy = stubFetch({ 'POST /discussions/d1/invite': () => json({ url: 'https://example.test/between#t=NEWNEWNEWNEW' }) });
    mount(<InviteBox discussionId="d1" initialUrl={URL_} />);
    fireEvent.click(screen.getByRole('button', { name: betweenPl.invite.renew }));
    expect(screen.getByText(betweenPl.invite.renewConfirm)).toBeTruthy();
    expect(spy.calls()).toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: betweenPl.invite.renewYes }));
    expect(await screen.findByDisplayValue('https://example.test/between#t=NEWNEWNEWNEW')).toBeTruthy();
  });

  it('loads the current link for the discussion page', async () => {
    stubFetch({ 'GET /discussions/d1/invite': () => json({ url: URL_ }) });
    mount(<InviteBox discussionId="d1" />);
    expect(await screen.findByDisplayValue(URL_)).toBeTruthy();
  });
});
