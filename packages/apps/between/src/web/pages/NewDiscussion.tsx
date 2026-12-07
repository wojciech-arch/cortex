import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Button, CrisisScreen, Page } from '@cortex/platform-ui';
import { api, discussionsKey } from '../api';
import { InviteBox } from '../components/InviteBox';
import { useBetweenT } from '../t';
import { errorText, useLocale } from '../useLocale';

const MAX = 200;
const MIN = 3;

export function NewDiscussion() {
  const t = useBetweenT();
  const locale = useLocale();
  const nav = useNavigate();
  const qc = useQueryClient();
  const [topic, setTopic] = useState('');
  const [suggestion, setSuggestion] = useState<string | null>(null);
  const [crisis, setCrisis] = useState(false);
  const [created, setCreated] = useState<{ id: string; inviteUrl: string } | null>(null);

  const suggest = useMutation({
    mutationFn: () => api.suggestTopic({ topic: topic.trim(), locale }),
    onSuccess: (r) => { if ('crisis' in r) setCrisis(true); else setSuggestion(r.suggestion); },
  });
  const create = useMutation({
    mutationFn: () => api.create({ topic: topic.trim(), locale }),
    onSuccess: async (r) => { setCreated(r); await qc.invalidateQueries({ queryKey: discussionsKey }); },
  });

  if (crisis) return <Page title={t('home.title')}><CrisisScreen /></Page>;
  if (created) {
    return (
      <Page title={topic.trim()} className="break-words">
        <div className="space-y-6">
          <InviteBox discussionId={created.id} initialUrl={created.inviteUrl} />
          <Button onClick={() => nav(`/between/d/${encodeURIComponent(created.id)}`)}>{t('new.openDiscussion')}</Button>
        </div>
      </Page>
    );
  }

  const length = topic.trim().length;
  const valid = length >= MIN && length <= MAX;
  return (
    <Page title={t('home.new')}>
      <form onSubmit={(e) => { e.preventDefault(); if (valid && !create.isPending) create.mutate(); }} className="space-y-4">
        <div>
          <label htmlFor="topic" className="mb-1 block font-medium">{t('new.topicLabel')}</label>
          <textarea id="topic" value={topic} maxLength={MAX} rows={3} aria-describedby="topic-help topic-count"
            onChange={(e) => { setTopic(e.target.value); setSuggestion(null); }} className="w-full rounded border border-stone-300 bg-white p-3 text-base text-stone-900" />
          <p className="text-[color:var(--between-muted)]"><span id="topic-help">{t('new.topicHelp')}</span> <span id="topic-count">{t('new.counter', { count: topic.length })}</span></p>
        </div>
        {suggestion !== null ? (
          <div className="space-y-3 break-words rounded-lg border border-stone-300 bg-[var(--ui-card-bg,#fafaf9)] p-4">
            <p className="text-sm text-[color:var(--between-muted)]">{t('new.suggestionLabel')}</p>
            <p className="font-medium">{suggestion}</p>
            <div className="flex flex-wrap gap-2">
              <Button type="button" onClick={() => { setTopic(suggestion); setSuggestion(null); }}>{t('new.useSuggestion')}</Button>
              <Button type="button" variant="secondary" onClick={() => setSuggestion(null)}>{t('new.keepMine')}</Button>
            </div>
          </div>
        ) : null}
        {suggest.isError ? <p role="alert" className="text-[color:var(--between-alert)]">{errorText(suggest.error, t)}</p> : null}
        {create.isError ? <p role="alert" className="text-[color:var(--between-alert)]">{errorText(create.error, t)}</p> : null}
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="secondary" disabled={!valid || suggest.isPending} onClick={() => suggest.mutate()}>{t('new.suggest')}</Button>
          <Button type="submit" disabled={!valid || create.isPending}>{t('new.create')}</Button>
        </div>
      </form>
    </Page>
  );
}
