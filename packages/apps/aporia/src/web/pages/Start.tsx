import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiError, Button, Page } from '@cortex/platform-ui';
import { api } from '../api';
import { AppNav } from '../components/AppNav';
import { ContentLanguageNotice } from '../components/ContentLanguageNotice';
import { SignedOut } from '../components/SignedOut';
import { isSignedOut } from '../errors';
import { useAporiaT } from '../t';
import { errorText, useLocale } from '../useLocale';

const MIN = 20;
const MAX = 2000;

export function Start() {
  const t = useAporiaT();
  const locale = useLocale();
  const nav = useNavigate();
  const qc = useQueryClient();
  const home = useQuery({ queryKey: ['aporia', 'home', locale], queryFn: () => api.home(locale), retry: false });
  const [situation, setSituation] = useState('');
  const [spreadSlug, setSpreadSlug] = useState('pojedynczy-wglad');
  const create = useMutation({
    mutationFn: () => api.createSession({ situation: situation.trim(), spreadSlug, locale }),
    onSuccess: async (r) => {
      await qc.invalidateQueries({ queryKey: ['aporia', 'home'] });
      nav(`/aporia/s/${encodeURIComponent(r.id)}`);
    },
  });
  const spreads = home.data?.spreads ?? [];
  const drawable = home.data?.drawableCount ?? 0;
  const chosen = spreads.find((s) => s.slug === spreadSlug);
  const enoughCards = chosen ? drawable >= chosen.cardCount : false;
  const length = situation.trim().length;
  const missing = Math.max(0, MIN - length);
  const noSessionsLeft = home.data?.sessionsLeftToday === 0;
  const valid = length >= MIN && length <= MAX && enoughCards && !noSessionsLeft;
  const disabled = !valid || create.isPending;

  if (isSignedOut(home.error)) return <Page title="APORIA"><SignedOut /></Page>;
  if (home.error instanceof ApiError && home.error.status === 403) return <Page title={t('home.start')}><p>{t('home.needInvitation')}</p></Page>;

  return (
    <Page title={t('home.start')}>
      <AppNav />
      {home.data ? <ContentLanguageNotice language={home.data.contentLanguage} fallback={home.data.fallback} /> : null}
      <form onSubmit={(e: FormEvent) => { e.preventDefault(); if (valid && !create.isPending) create.mutate(); }} className="space-y-6">
        <div>
          <label htmlFor="situation" className="mb-1 block text-base font-medium">{t('start.situationLabel')}</label>
          <textarea id="situation" value={situation} onChange={(e) => setSituation(e.target.value)} rows={6} maxLength={MAX}
            aria-describedby="situation-hint situation-count" className="w-full rounded border border-ap-line p-3 text-base" />
          <p className="text-sm text-ap-muted">
            <span id="situation-hint">{t('start.situationHint')}</span>{' '}
            <span id="situation-count">{t('start.counter', { count: situation.length })}</span>
          </p>
          <p role="status" className="text-base text-ap-alert">{situation.length >= MAX ? t('start.atLimit') : null}</p>
        </div>
        <fieldset>
          <legend className="mb-2 text-base font-medium">{t('start.spread')}</legend>
          <div className="grid gap-2 sm:grid-cols-3">
            {spreads.map((s) => {
              const short = drawable < s.cardCount;
              return (
                <label key={s.slug} className={`rounded-lg border border-ap-line p-3 has-[:checked]:border-ap-accent has-[:checked]:bg-ap-card has-[:focus-visible]:outline has-[:focus-visible]:outline-2 ${short ? 'cursor-not-allowed opacity-50' : 'cursor-pointer'}`}>
                  <input type="radio" name="spread" value={s.slug} checked={spreadSlug === s.slug} disabled={short} onChange={() => setSpreadSlug(s.slug)} className="sr-only" />
                  <span className="block text-base">{s.name}</span>
                  <span className="block text-sm text-ap-muted">{s.purpose}</span>
                  {short ? <span className="mt-1 block text-sm text-ap-alert">{t('start.notEnough')}</span> : null}
                </label>
              );
            })}
          </div>
        </fieldset>
        {noSessionsLeft ? <p>{t('home.noSessionsLeft')}</p> : null}
        {home.isError ? <p role="alert" className="text-ap-alert">{errorText(home.error, t)}</p> : null}
        {create.isError ? <p role="alert" className="text-ap-alert">{errorText(create.error, t)}</p> : null}
        <div>
          <Button type="submit" disabled={disabled} aria-describedby={disabled && missing > 0 ? 'draw-hint' : undefined}
            className="w-full sm:w-auto">
            {t('start.draw')}
          </Button>
          <p id="draw-hint" aria-live="polite" className="mt-2 text-base text-ap-muted">{missing > 0 ? t('start.missing', { count: missing }) : null}</p>
        </div>
      </form>
    </Page>
  );
}
