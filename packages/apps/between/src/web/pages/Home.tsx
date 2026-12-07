import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Button, Page } from '@cortex/platform-ui';
import { api, discussionsKey } from '../api';
import { statusOf } from '../statusOf';
import { useBetweenT } from '../t';
import { errorText, useLocale } from '../useLocale';

const tokenFrom = (hash: string): string | null => new URLSearchParams(hash.replace(/^#/, '')).get('t');

export function Home() {
  const t = useBetweenT();
  const locale = useLocale();
  const nav = useNavigate();
  const { hash } = useLocation();
  const [token] = useState(() => tokenFrom(hash));
  const started = useRef(false);
  const claim = useMutation({
    mutationFn: (tok: string) => api.claim({ token: tok, locale }),
    onSuccess: (r) => nav(`/between/d/${encodeURIComponent(r.discussionId)}`),
  });
  const list = useQuery({ queryKey: discussionsKey, queryFn: api.list, retry: false });

  useEffect(() => {
    if (token === null || started.current) return;
    started.current = true;
    nav({ hash: '' }, { replace: true });
    claim.mutate(token);
  }, [token, nav, claim]);

  return (
    <Page title={t('home.title')}>
      {claim.isError ? (
        <div className="mb-6 space-y-3">
          <p role="alert" className="text-red-700">{errorText(claim.error, t)}</p>
          {token !== null ? <Button variant="secondary" onClick={() => claim.mutate(token)}>{t('home.retry')}</Button> : null}
        </div>
      ) : null}
      <div className="mb-6"><Button onClick={() => nav('/between/new')}>{t('home.new')}</Button></div>
      {list.isError ? <p role="alert" className="text-red-700">{errorText(list.error, t)}</p> : null}
      {list.isPending ? <p>{t('home.loading')}</p> : null}
      {list.data && list.data.discussions.length === 0 ? <p>{t('home.empty')}</p> : null}
      <ul className="space-y-3">
        {(list.data?.discussions ?? []).map((d) => (
          <li key={d.id}>
            <Link to={`/between/d/${encodeURIComponent(d.id)}`} className="block min-h-11 rounded-lg border border-stone-300 bg-[var(--ui-card-bg,#fafaf9)] p-4 hover:bg-stone-100">
              <span className="block break-words font-medium">{d.topic}</span>
              <span className="block text-stone-600">{t(`status.${statusOf(d)}`)}</span>
            </Link>
          </li>
        ))}
      </ul>
    </Page>
  );
}
