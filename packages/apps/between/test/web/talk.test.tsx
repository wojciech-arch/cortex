import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { Talk } from '../../src/web/components/Talk';
import { DoneButton } from '../../src/web/components/DoneButton';
import { pollInterval } from '../../src/web/pages/DiscussionPage';
import { betweenPl } from '../../src/web/locales/pl';
import { json, mount, msg, noContent, round, setupI18n, stubFetch, view } from './helpers';

setupI18n();
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const CONSENT = 'Gdy obie strony to zaznaczą, druga osoba zobaczy całą Twoją rozmowę z tej rundy, a Ty jej. Do tego czasu możesz to cofnąć.';

describe('Talk', () => {
  it('shows my side only, shows the other side as a status word, and sends the answer on the button', async () => {
    const mine = view({ rounds: [round({ messages: [msg(1, 'a', 'user', 'Zmywam codziennie.'), msg(2, 'a', 'assistant', 'Co się wtedy dzieje?')] })] });
    const spy = stubFetch({
      'POST /discussions/d1/messages': () => json({ kind: 'question', message: msg(4, 'a', 'assistant', 'A co czujesz?') }),
      'GET /discussions/d1': () => json(mine),
    });
    mount(<Talk view={mine} />);
    expect(screen.getByText('Zmywam codziennie.')).toBeTruthy();
    expect(screen.getByText('Co się wtedy dzieje?')).toBeTruthy();
    expect(screen.getByText(new RegExp(betweenPl.status.talking))).toBeTruthy();
    const box = screen.getByRole('textbox', { name: betweenPl.talk.placeholder });
    fireEvent.change(box, { target: { value: 'Czuję się niedoceniona.' } });
    fireEvent.keyDown(box, { key: 'Enter' });
    expect(spy.calls()).not.toContain('POST /discussions/d1/messages');
    fireEvent.click(screen.getByRole('button', { name: betweenPl.talk.send }));
    await waitFor(() => expect(spy.bodies('POST /discussions/d1/messages')).toEqual([{ text: 'Czuję się niedoceniona.' }]));
  });

  it('never renders a message of the other side, even if the data carried one', () => {
    stubFetch({});
    const leaky = view({ rounds: [round({ messages: [msg(1, 'a', 'user', 'moje'), msg(2, 'b', 'user', 'SEKRET DRUGIEJ STRONY')] })] });
    mount(<Talk view={leaky} />);
    expect(screen.getByText('moje')).toBeTruthy();
    expect(document.body.textContent).not.toContain('SEKRET DRUGIEJ STRONY');
  });

  it('shows the not-a-therapist line on an empty conversation only', () => {
    stubFetch({});
    mount(<Talk view={view()} />);
    expect(screen.getByText(betweenPl.talk.notTherapist)).toBeTruthy();
    cleanup();
    mount(<Talk view={view({ rounds: [round({ messages: [msg(1, 'a', 'user', 'x')] })] })} />);
    expect(screen.queryByText(betweenPl.talk.notTherapist)).toBeNull();
  });

  it('keeps the draft and shows the localized text when the previous answer is still processing', async () => {
    stubFetch({ 'POST /discussions/d1/messages': () => json({ code: 'in-progress', message: 'Still processing, wait.' }, 409) });
    mount(<Talk view={view()} />);
    const box = screen.getByRole('textbox', { name: betweenPl.talk.placeholder }) as HTMLTextAreaElement;
    fireEvent.change(box, { target: { value: 'Druga odpowiedź' } });
    fireEvent.click(screen.getByRole('button', { name: betweenPl.talk.send }));
    expect((await screen.findByRole('alert')).textContent).toBe(betweenPl.errors.inProgress);
    expect(box.value).toBe('Druga odpowiedź');
  });

  it('disables "I have said it" while an answer is being sent', async () => {
    let release!: (r: Response) => void;
    stubFetch({
      'POST /discussions/d1/messages': () => new Promise<Response>((r) => { release = r; }),
      'GET /discussions/d1': () => json(view()),
      'GET /discussions': () => json({ discussions: [] }),
    });
    mount(<Talk view={view()} />);
    const done = screen.getByRole('button', { name: betweenPl.done.button }) as HTMLButtonElement;
    expect(done.disabled).toBe(false);
    fireEvent.change(screen.getByRole('textbox', { name: betweenPl.talk.placeholder }), { target: { value: 'Odpowiedź' } });
    fireEvent.click(screen.getByRole('button', { name: betweenPl.talk.send }));
    await waitFor(() => expect(done.disabled).toBe(true));
    release(json({ kind: 'question', message: msg(4, 'a', 'assistant', 'A co dalej?') }));
    await waitFor(() => expect(done.disabled).toBe(false));
  });

  it('offers Try again after ai-unavailable and calls /retry', async () => {
    const spy = stubFetch({
      'POST /discussions/d1/messages': () => json({ code: 'ai-unavailable', message: 'Unavailable.' }, 503),
      'POST /discussions/d1/retry': () => json({ kind: 'question', message: msg(3, 'a', 'assistant', 'Dobrze.') }),
      'GET /discussions/d1': () => json(view()),
    });
    mount(<Talk view={view()} />);
    fireEvent.change(screen.getByRole('textbox', { name: betweenPl.talk.placeholder }), { target: { value: 'Hej' } });
    fireEvent.click(screen.getByRole('button', { name: betweenPl.talk.send }));
    fireEvent.click(await screen.findByRole('button', { name: betweenPl.talk.retry }));
    expect(screen.getByRole('alert').textContent).toBe(betweenPl.errors.aiUnavailableSaved);
    await waitFor(() => expect(spy.calls()).toContain('POST /discussions/d1/retry'));
  });

  it('shows the crisis screen when the interviewer reports a crisis', async () => {
    stubFetch({ 'POST /discussions/d1/messages': () => json({ kind: 'crisis' }), 'GET /discussions/d1': () => json(view()) });
    mount(<Talk view={view()} />);
    fireEvent.change(screen.getByRole('textbox', { name: betweenPl.talk.placeholder }), { target: { value: 'Nie daję rady' } });
    fireEvent.click(screen.getByRole('button', { name: betweenPl.talk.send }));
    expect(await screen.findByText(/116 123/)).toBeTruthy();
  });

  it('closes the discussion only after a confirmation that says nothing will be revealed', async () => {
    const spy = stubFetch({ 'POST /discussions/d1/close': () => noContent(), 'GET /discussions/d1': () => json(view()) });
    mount(<Talk view={view()} />);
    fireEvent.click(screen.getByRole('button', { name: betweenPl.talk.menu }));
    fireEvent.click(screen.getByRole('button', { name: betweenPl.talk.close }));
    expect(screen.getByText(betweenPl.talk.closeConfirm)).toBeTruthy();
    expect(spy.calls()).not.toContain('POST /discussions/d1/close');
    fireEvent.click(screen.getByRole('button', { name: betweenPl.talk.closeYes }));
    await waitFor(() => expect(spy.calls()).toContain('POST /discussions/d1/close'));
  });
});

describe('DoneButton', () => {
  it('takes two presses: the closing question first, then a consent dialog before /done', async () => {
    const spy = stubFetch({
      'POST /discussions/d1/closing': () => json({ message: msg(9, 'a', 'assistant', 'Czy chcesz coś dodać?') }),
      'POST /discussions/d1/done': () => json({ bothDone: false }),
      'GET /discussions/d1': () => json(view()),
    });
    mount(<DoneButton discussionId="d1" mine="talking" closingAsked={false} />);
    fireEvent.click(screen.getByRole('button', { name: betweenPl.done.button }));
    expect(await screen.findByText(betweenPl.done.closingHelp)).toBeTruthy();
    expect(spy.calls()).toContain('POST /discussions/d1/closing');
    expect(spy.calls()).not.toContain('POST /discussions/d1/done');

    fireEvent.click(screen.getByRole('button', { name: betweenPl.done.button }));
    expect(screen.getByRole('dialog').textContent).toContain(CONSENT);
    expect(spy.calls()).not.toContain('POST /discussions/d1/done');
    fireEvent.click(screen.getByRole('button', { name: betweenPl.done.confirm }));
    await waitFor(() => expect(spy.calls()).toContain('POST /discussions/d1/done'));
  });

  it('goes straight to the dialog when the closing question was already asked', () => {
    const spy = stubFetch({});
    mount(<DoneButton discussionId="d1" mine="talking" closingAsked />);
    fireEvent.click(screen.getByRole('button', { name: betweenPl.done.button }));
    expect(screen.getByRole('dialog')).toBeTruthy();
    expect(spy.calls()).toEqual([]);
  });

  it('shows the waiting text and an undo that sends DELETE /done', async () => {
    const spy = stubFetch({ 'DELETE /discussions/d1/done': () => noContent(), 'GET /discussions/d1': () => json(view()) });
    mount(<DoneButton discussionId="d1" mine="done" closingAsked />);
    expect(screen.getByText(betweenPl.done.waiting)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: betweenPl.done.undo }));
    await waitFor(() => expect(spy.calls()).toContain('DELETE /discussions/d1/done'));
  });
});

describe('pollInterval', () => {
  const revealing = (over: { storyFailed?: boolean } = {}) => view({ mine: 'done', theirs: 'done', rounds: [round({ state: 'revealing', ...over })] });
  it('polls every 5 s while the story is being written', () => { expect(pollInterval(revealing())).toBe(5000); });
  it('stops polling once the story failed', () => { expect(pollInterval(revealing({ storyFailed: true }))).toBe(false); });
  it('polls while waiting for the other person, and not while talking or after the reveal', () => {
    expect(pollInterval(view({ mine: 'done' }))).toBe(5000);
    expect(pollInterval(view())).toBe(false);
    expect(pollInterval(view({ rounds: [round({ state: 'revealed' })] }))).toBe(false);
    expect(pollInterval(view({ state: 'closed', mine: 'done' }))).toBe(false);
  });
});

describe('Talk: bringing the two closer', () => {
  const sw = () => screen.getByRole('checkbox', { name: betweenPl.closer.switch }) as HTMLInputElement;

  it('shows the same-events share, or that there is not enough yet', () => {
    stubFetch({});
    mount(<Talk view={view({ closeness: { percent: 40, canBringCloser: true } })} />);
    expect(screen.getByText('Wspólne wydarzenia: 40%')).toBeTruthy();
    cleanup();
    mount(<Talk view={view()} />);
    expect(screen.getByText(betweenPl.closer.notYet)).toBeTruthy();
  });

  it('disables the switch and says why when there is nothing to bring closer', () => {
    stubFetch({});
    mount(<Talk view={view()} />);
    expect(sw().disabled).toBe(true);
    const reason = screen.getByText(betweenPl.closer.nothing);
    expect(sw().getAttribute('aria-describedby')).toBe(reason.id);
  });

  it('locks the switch while sending and keeps it for Try again', async () => {
    const v = view({ closeness: { percent: 20, canBringCloser: true } });
    let release!: (r: Response) => void;
    const spy = stubFetch({
      'POST /discussions/d1/messages': () => new Promise<Response>((r) => { release = r; }),
      'POST /discussions/d1/retry': () => json({ kind: 'question', message: msg(3, 'a', 'assistant', 'Co było w sobotę?', true) }),
      'GET /discussions/d1': () => json(v),
      'GET /discussions': () => json({ discussions: [] }),
    });
    mount(<Talk view={v} />);
    fireEvent.click(sw());
    fireEvent.change(screen.getByRole('textbox', { name: betweenPl.talk.placeholder }), { target: { value: 'Odpowiedź' } });
    fireEvent.click(screen.getByRole('button', { name: betweenPl.talk.send }));
    await waitFor(() => expect(sw().disabled).toBe(true));
    release(json({ code: 'ai-unavailable', message: 'Unavailable.' }, 503));
    fireEvent.click(await screen.findByRole('button', { name: betweenPl.talk.retry }));
    await waitFor(() => expect(spy.bodies('POST /discussions/d1/retry')).toEqual([{ closer: true }]));
    await waitFor(() => expect(sw().checked).toBe(false));
  });

  it('sends closer with the answer when switched on, then switches off', async () => {
    const v = view({ closeness: { percent: 20, canBringCloser: true } });
    const spy = stubFetch({
      'POST /discussions/d1/messages': () => json({ kind: 'question', message: msg(4, 'a', 'assistant', 'Co było w sobotę?', true) }),
      'GET /discussions/d1': () => json(v),
      'GET /discussions': () => json({ discussions: [] }),
    });
    mount(<Talk view={v} />);
    expect(screen.queryByText(betweenPl.closer.nothing)).toBeNull();
    fireEvent.click(sw());
    fireEvent.change(screen.getByRole('textbox', { name: betweenPl.talk.placeholder }), { target: { value: 'Odpowiedź' } });
    fireEvent.click(screen.getByRole('button', { name: betweenPl.talk.send }));
    await waitFor(() => expect(spy.bodies('POST /discussions/d1/messages')).toEqual([{ text: 'Odpowiedź', closer: true }]));
    await waitFor(() => expect(sw().checked).toBe(false));
  });

  it('labels a bring-closer question', () => {
    stubFetch({});
    mount(<Talk view={view({ rounds: [round({ messages: [msg(1, 'a', 'user', 'x'), msg(2, 'a', 'assistant', 'Co było w sobotę?', true), msg(3, 'a', 'assistant', 'Zwykłe pytanie')] })] })} />);
    expect(screen.getAllByText(betweenPl.closer.label)).toHaveLength(1);
  });
});
