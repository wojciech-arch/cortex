import { useState } from 'react';
import { useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Button, Page } from '@cortex/platform-ui';
import { api, discussionKey, type DiscussionView, type RoundView } from '../api';
import { InviteBox } from '../components/InviteBox';
import { Reveal } from '../components/Reveal';
import { SupportPanel } from '../components/SupportPanel';
import { Talk } from '../components/Talk';
import { useBetweenT } from '../t';
import { errorText } from '../useLocale';

const POLL_MS = 5000;

/** Polls while the story is written or the other person is still talking; a failed story stops it, so the page never loops. */
export function pollInterval(v: DiscussionView | undefined): number | false {
  if (!v || v.state === 'closed' || v.blocked) return false;
  const current = v.rounds[v.rounds.length - 1];
  if (!current) return false;
  if (current.state === 'revealing') return current.storyFailed ? false : POLL_MS;
  return current.state === 'active' && v.mine === 'done' ? POLL_MS : false;
}

function RoundLinks({ rounds, onOpen }: { rounds: RoundView[]; onOpen: (n: number) => void }) {
  const t = useBetweenT();
  if (rounds.length === 0) return null;
  return (
    <ul className="flex flex-wrap gap-2">
      {rounds.map((r) => <li key={r.id}><Button variant="secondary" onClick={() => onOpen(r.n)}>{t('reveal.round', { n: r.n })}</Button></li>)}
    </ul>
  );
}

export function DiscussionPage() {
  const t = useBetweenT();
  const { id = '' } = useParams();
  const [openRound, setOpenRound] = useState<number | null>(null);
  const q = useQuery({ queryKey: discussionKey(id), queryFn: () => api.view(id), refetchInterval: (query) => pollInterval(query.state.data) });

  if (q.isError) return <Page><p role="alert" className="text-[color:var(--between-alert)]">{errorText(q.error, t)}</p></Page>;
  const v = q.data;
  if (!v) return <Page><p>{t('home.loading')}</p></Page>;

  const current = v.rounds[v.rounds.length - 1];
  const revealed = v.rounds.filter((r) => r.state === 'revealed');
  const opened = openRound === null ? undefined : revealed.find((r) => r.n === openRound);

  if (opened) {
    return (
      <Page title={v.topic} className="break-words">
        <div className="space-y-6">
          <Button variant="secondary" onClick={() => setOpenRound(null)}>{t('reveal.back')}</Button>
          <Reveal view={v} round={opened} canContinue={false} />
        </div>
      </Page>
    );
  }

  if (v.state === 'closed') {
    return (
      <Page title={v.topic} className="break-words">
        <div className="space-y-6">
          <p>{t('closed.body')}</p>
          {v.disclosedBySelf ? <SupportPanel discussionId={v.id} canClose={false} /> : null}
          <RoundLinks rounds={revealed} onOpen={setOpenRound} />
        </div>
      </Page>
    );
  }

  if (v.blocked || current?.state === 'blocked') {
    return (
      <Page title={v.topic} className="break-words">
        <div className="space-y-6">
          {v.disclosedBySelf ? <SupportPanel discussionId={v.id} canClose /> : <p>{t('paused.body')}</p>}
          <RoundLinks rounds={revealed} onOpen={setOpenRound} />
        </div>
      </Page>
    );
  }

  if (current?.state === 'revealing') {
    return (
      <Page title={v.topic} className="break-words">
        <div className="space-y-6">
          {current.storyFailed ? <p role="alert">{t('reveal.failed')}</p> : <p role="status">{t('reveal.writing')}</p>}
          <RoundLinks rounds={revealed} onOpen={setOpenRound} />
        </div>
      </Page>
    );
  }

  if (current?.state === 'revealed') {
    return (
      <Page title={v.topic} className="break-words">
        <div className="space-y-8">
          <Reveal view={v} round={current} canContinue />
          <RoundLinks rounds={revealed.filter((r) => r.id !== current.id)} onOpen={setOpenRound} />
        </div>
      </Page>
    );
  }

  return (
    <Page>
      <div className="space-y-6">
        {v.side === 'a' && v.theirs === 'invited' ? <InviteBox discussionId={v.id} /> : null}
        <Talk view={v} />
        <RoundLinks rounds={revealed} onOpen={setOpenRound} />
      </div>
    </Page>
  );
}
