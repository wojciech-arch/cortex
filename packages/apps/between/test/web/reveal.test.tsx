import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { Reveal } from '../../src/web/components/Reveal';
import { betweenPl } from '../../src/web/locales/pl';
import { json, mount, msg, round, setupI18n, stubFetch, view } from './helpers';

setupI18n();
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const story = {
  shared: ['Obie osoby chcą spokoju w domu.'],
  differing: [{ topic: 'Naczynia', a: 'Zmywam częściej.', b: 'Zmywam wieczorem.' }],
  oneSided: [{ side: 'b', text: 'Brakuje mi rozmowy.' }],
  feelings: { a: ['Zmęczenie'], b: ['Żal'] },
};
const revealed = round({
  state: 'revealed',
  story: { pl: story },
  messages: [msg(1, 'a', 'user', 'MOJA WYPOWIEDŹ'), msg(2, 'a', 'assistant', 'Pytanie do mnie'), msg(3, 'b', 'user', 'JEJ WYPOWIEDŹ')],
});

describe('Reveal', () => {
  it('orders the sections shared, differing, one-sided, feelings before the transcripts', () => {
    stubFetch({});
    mount(<Reveal view={view({ rounds: [revealed] })} round={revealed} canContinue />);
    const headings = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent);
    expect(headings).toEqual([betweenPl.reveal.shared, betweenPl.reveal.differing, betweenPl.reveal.oneSided, betweenPl.reveal.feelings]);
    const tablist = screen.getByRole('tablist');
    const lastHeading = screen.getByRole('heading', { name: betweenPl.reveal.feelings });
    expect(lastHeading.compareDocumentPosition(tablist) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByText('Obie osoby chcą spokoju w domu.')).toBeTruthy();
  });

  it('labels the differing columns and one-sided items from the viewer side', () => {
    stubFetch({});
    mount(<Reveal view={view({ side: 'b', rounds: [revealed] })} round={revealed} canContinue />);
    const table = screen.getByRole('table');
    const headers = within(table).getAllByRole('columnheader').map((h) => h.textContent);
    expect(headers).toEqual([betweenPl.reveal.topic, betweenPl.reveal.you, betweenPl.reveal.them]);
    const row = within(table).getAllByRole('row')[1] as HTMLElement;
    expect(within(row).getAllByRole('cell').map((c) => c.textContent)).toEqual(['Naczynia', 'Zmywam wieczorem.', 'Zmywam częściej.']);
    expect(screen.getByRole('heading', { name: betweenPl.reveal.yourFeelings }).nextElementSibling?.textContent).toContain('Żal');
  });

  it('shows my conversation first and the other side on the second tab', () => {
    stubFetch({});
    mount(<Reveal view={view({ rounds: [revealed] })} round={revealed} canContinue />);
    expect(screen.getByText('MOJA WYPOWIEDŹ')).toBeTruthy();
    expect(screen.queryByText('JEJ WYPOWIEDŹ')).toBeNull();
    fireEvent.click(screen.getByRole('tab', { name: betweenPl.reveal.theirTranscript }));
    expect(screen.getByText('JEJ WYPOWIEDŹ')).toBeTruthy();
    expect(screen.queryByText('MOJA WYPOWIEDŹ')).toBeNull();
  });

  it('falls back to the other language story when only that one exists', () => {
    stubFetch({});
    const enOnly = round({ state: 'revealed', story: { en: { ...story, shared: ['Both want peace.'] } } });
    mount(<Reveal view={view({ rounds: [enOnly] })} round={enOnly} canContinue={false} />);
    expect(screen.getByText('Both want peace.')).toBeTruthy();
  });

  it('refuses to render a round that is not revealed', () => {
    stubFetch({});
    const hidden = round({ state: 'revealing', story: { pl: story }, messages: [msg(3, 'b', 'user', 'JEJ WYPOWIEDŹ')] });
    mount(<Reveal view={view({ rounds: [hidden] })} round={hidden} canContinue />);
    expect(document.body.textContent).not.toContain('JEJ WYPOWIEDŹ');
    expect(document.body.textContent).not.toContain('Obie osoby');
  });

  it('opens the next round from the button', async () => {
    const spy = stubFetch({ 'POST /discussions/d1/rounds': () => json({ n: 2 }, 201), 'GET /discussions/d1': () => json(view()) });
    mount(<Reveal view={view({ rounds: [revealed] })} round={revealed} canContinue />);
    fireEvent.click(screen.getByRole('button', { name: 'Zacznij rundę 2' }));
    await waitFor(() => expect(spy.calls()).toContain('POST /discussions/d1/rounds'));
  });

  it('names the round the button opens', () => {
    stubFetch({});
    const second = { ...revealed, id: 'r2', n: 2 };
    mount(<Reveal view={view({ rounds: [revealed, second] })} round={second} canContinue />);
    expect(screen.getByRole('button', { name: 'Zacznij rundę 3' })).toBeTruthy();
  });

  it('says the story was removed when the other person left, not that it failed', () => {
    stubFetch({});
    const gone = round({ state: 'revealed', story: null, messages: [msg(1, 'a', 'user', 'MOJA WYPOWIEDŹ')] });
    mount(<Reveal view={view({ state: 'closed', rounds: [gone] })} round={gone} canContinue={false} />);
    expect(screen.getByText(betweenPl.reveal.storyRemoved)).toBeTruthy();
    expect(screen.queryByText(betweenPl.reveal.failed)).toBeNull();
  });
});

describe('Reveal: bring-closer questions', () => {
  it('labels them in the transcripts too', () => {
    stubFetch({});
    const r = round({ state: 'revealed', story: { pl: story }, messages: [msg(1, 'a', 'assistant', 'Co było w sobotę?', true), msg(2, 'a', 'user', 'Byłam tam')] });
    mount(<Reveal view={view({ rounds: [r] })} round={r} canContinue={false} />);
    expect(screen.getAllByText(betweenPl.closer.label)).toHaveLength(1);
  });
});
