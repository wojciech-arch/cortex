import { useState, type ReactNode } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Button } from '@cortex/platform-ui';
import { api, discussionKey, discussionsKey, storyFor, type DiscussionView, type RoundView, type Side } from '../api';
import { useBetweenT } from '../t';
import { errorText, useLocale } from '../useLocale';

const sideOf = (viewer: Side, side: Side): 'you' | 'them' => (viewer === side ? 'you' : 'them');

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-2">
      <h2 className="text-xl font-medium">{title}</h2>
      {children}
    </section>
  );
}

const List = ({ items }: { items: string[] }) => <ul className="list-disc space-y-1 pl-5">{items.map((s, i) => <li key={`${i}-${s}`}>{s}</li>)}</ul>;

/** Defence in depth: the server only sends the other side's words for a revealed round, and this component refuses anything else. */
export function Reveal({ view, round, canContinue }: { view: DiscussionView; round: RoundView; canContinue: boolean }) {
  const t = useBetweenT();
  const locale = useLocale();
  const qc = useQueryClient();
  const [tab, setTab] = useState<'mine' | 'theirs'>('mine');
  const next = useMutation({
    mutationFn: () => api.nextRound(view.id),
    onSuccess: () => Promise.all([qc.invalidateQueries({ queryKey: discussionKey(view.id) }), qc.invalidateQueries({ queryKey: discussionsKey })]),
  });
  if (round.state !== 'revealed') return null;

  const story = storyFor(round.story, locale);
  if (!story) return <p role="alert">{t('reveal.failed')}</p>;
  const me = view.side;
  const mine = round.messages.filter((m) => m.side === me);
  const theirs = round.messages.filter((m) => m.side !== me);
  const shown = tab === 'mine' ? mine : theirs;
  const feelings = story.feelings;
  const label = (side: Side) => t(`reveal.${sideOf(me, side)}`);
  const tabClass = (on: boolean) => `flex-1 ${on ? 'ring-2 ring-teal-700' : ''}`;

  return (
    <div className="space-y-8">
      {round.n > 1 ? <p className="text-stone-600">{t('reveal.round', { n: round.n })}</p> : null}
      {story.shared.length > 0 ? <Section title={t('reveal.shared')}><List items={story.shared} /></Section> : null}

      {story.differing.length > 0 ? (
        <Section title={t('reveal.differing')}>
          <table className="hidden w-full border-collapse text-left sm:table">
            <thead>
              <tr>
                <th className="border-b border-stone-300 p-2">{t('reveal.topic')}</th>
                <th className="border-b border-stone-300 p-2">{t('reveal.you')}</th>
                <th className="border-b border-stone-300 p-2">{t('reveal.them')}</th>
              </tr>
            </thead>
            <tbody>
              {story.differing.map((row, i) => (
                <tr key={`${i}-${row.topic}`} className="align-top">
                  <td className="border-b border-stone-200 p-2 font-medium">{row.topic}</td>
                  <td className="border-b border-stone-200 p-2">{me === 'a' ? row.a : row.b}</td>
                  <td className="border-b border-stone-200 p-2">{me === 'a' ? row.b : row.a}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <ul className="space-y-3 sm:hidden">
            {story.differing.map((row, i) => (
              <li key={`${i}-${row.topic}`} className="space-y-2 rounded-lg border border-stone-300 p-3">
                <p className="font-medium">{row.topic}</p>
                <p><span className="block text-sm text-stone-600">{t('reveal.you')}</span>{me === 'a' ? row.a : row.b}</p>
                <p><span className="block text-sm text-stone-600">{t('reveal.them')}</span>{me === 'a' ? row.b : row.a}</p>
              </li>
            ))}
          </ul>
        </Section>
      ) : null}

      {story.oneSided.length > 0 ? (
        <Section title={t('reveal.oneSided')}>
          <ul className="list-disc space-y-1 pl-5">
            {story.oneSided.map((o, i) => <li key={`${i}-${o.text}`}><span className="text-stone-600">{label(o.side)}: </span>{o.text}</li>)}
          </ul>
        </Section>
      ) : null}

      {feelings.a.length + feelings.b.length > 0 ? (
        <Section title={t('reveal.feelings')}>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1">
              <h3 className="font-medium">{t('reveal.yourFeelings')}</h3>
              <List items={me === 'a' ? feelings.a : feelings.b} />
            </div>
            <div className="space-y-1">
              <h3 className="font-medium">{t('reveal.theirFeelings')}</h3>
              <List items={me === 'a' ? feelings.b : feelings.a} />
            </div>
          </div>
        </Section>
      ) : null}

      <section className="space-y-3">
        <div role="tablist" aria-label={t('reveal.transcripts')} className="flex gap-2">
          <Button role="tab" variant="secondary" aria-selected={tab === 'mine'} className={tabClass(tab === 'mine')} onClick={() => setTab('mine')}>{t('reveal.yourTranscript')}</Button>
          <Button role="tab" variant="secondary" aria-selected={tab === 'theirs'} className={tabClass(tab === 'theirs')} onClick={() => setTab('theirs')}>{t('reveal.theirTranscript')}</Button>
        </div>
        <ol role="tabpanel" className="space-y-3">
          {shown.map((m) => (
            <li key={m.id} className={m.role === 'user' ? 'rounded-lg bg-teal-50 p-3 text-stone-900' : 'rounded-lg border border-stone-200 p-3 text-stone-700'}>{m.text}</li>
          ))}
        </ol>
      </section>

      {canContinue ? (
        <div className="space-y-2">
          {next.isError ? <p role="alert" className="text-red-700">{errorText(next.error, t)}</p> : null}
          <Button disabled={next.isPending} onClick={() => next.mutate()}>{t('reveal.nextRound')}</Button>
        </div>
      ) : null}
    </div>
  );
}
