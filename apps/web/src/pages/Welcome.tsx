import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useQueryClient } from '@tanstack/react-query';
import { isLocale } from '@cortex/platform-core';
import { apiFetch, ApiError, Button, ErrorBoundary, Page, type AppWeb } from '@cortex/platform-ui';
import { addAppNamespace, useCommonT } from '@cortex/platform-i18n';
import { errorText, isAbort } from '../errorText';
import { useAppTheme } from '../useAppTheme';
import type { Me } from '../useMe';

// Same folding as normalizePhrase in @cortex/platform-auth, which the web cannot import (it pulls in node:crypto).
function foldWord(word: string): string {
  return word.normalize('NFD').replace(/\p{M}/gu, '').replace(/[łŁ]/g, 'l').toLowerCase().trim();
}

export function Welcome({ apps }: { apps: Readonly<Record<string, () => Promise<{ default: AppWeb }>>> }) {
  const { slug = '' } = useParams();
  const location = useLocation();
  const t = useCommonT();
  const { i18n } = useTranslation();
  const nav = useNavigate();
  const qc = useQueryClient();
  const [phrase, setPhrase] = useState<string | null>(null);
  const [joinedApp, setJoinedApp] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [Notice, setNotice] = useState<AppWeb['welcomeNotice']>();
  const [confirmed, setConfirmed] = useState(false);
  const started = useRef(false);
  const tokenRef = useRef<string | null>(null);
  const noticeSlug = joinedApp ?? slug;
  const appName = slug.charAt(0).toUpperCase() + slug.slice(1);
  useAppTheme(apps, slug);

  useEffect(() => {
    const load = apps[noticeSlug];
    if (!load) return;
    // The notice renders with the app's namespace, so the namespace must be loaded first.
    void load()
      .then(async (m) => {
        await addAppNamespace(noticeSlug, m.default.locales, isLocale(i18n.language) ? i18n.language : 'pl');
        setNotice(() => m.default.welcomeNotice);
      })
      .catch(() => setNotice(undefined));
  }, [apps, noticeSlug, i18n.language]);

  async function goToApp(target: string) {
    const mod = await (apps[target]?.() ?? Promise.resolve(null)).catch((e: unknown) => {
      console.warn(JSON.stringify({
        event: 'app-module-load-failed', slug: target, error: e instanceof Error ? e.name : 'unknown',
        hint: 'The app opened without the invitation; reload the page to load the app again.',
      }));
      return null;
    });
    const token = tokenRef.current;
    nav(mod?.default.acceptsJoinToken === true && token ? { pathname: `/${target}`, hash: `t=${token}` } : `/${target}`, { replace: true });
  }

  function redeem(token: string) {
    tokenRef.current = token;
    setPhrase(null);
    setJoinedApp(null);
    setConfirmed(false);
    setError(null);
    apiFetch<{ phrase: string; app: string }>('/api/auth/phrase/join', { method: 'POST', json: { token, locale: isLocale(i18n.language) ? i18n.language : 'pl' } })
      .then((r) => { setJoinedApp(r.app); setPhrase(r.phrase); })
      .catch((e: unknown) => {
        if (isAbort(e)) return;
        if (e instanceof ApiError && e.code === 'already-joined') void goToApp(slug);
        else setError(errorText(t, e));
      });
  }

  // Mount-only: the single-use token is read once and removed from the URL before the request, so reload/Back can never re-join.
  // Links carry it in the fragment (#t=), which never reaches server logs; ?t= is read for links issued before that.
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const token = new URLSearchParams(location.hash.slice(1)).get('t') ?? new URLSearchParams(location.search).get('t');
    if (!token) {
      const me = qc.getQueryData<Me | null>(['me']);
      if (me?.isAnonymous) nav(`/${slug}`, { replace: true });
      else setError(t('phrase.linkInvalid'));
      return;
    }
    nav({ pathname: location.pathname, search: '', hash: '' }, { replace: true });
    redeem(token);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // A second link pasted into a tab already on this page only changes the fragment, so the mount effect never sees it.
  useEffect(() => {
    function onHashChange() {
      const token = new URLSearchParams(window.location.hash.slice(1)).get('t');
      if (!token) return;
      nav({ pathname: window.location.pathname, search: '', hash: '' }, { replace: true });
      redeem(token);
    }
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!phrase || confirmed) return;
    const guard = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', guard);
    return () => window.removeEventListener('beforeunload', guard);
  }, [phrase, confirmed]);

  async function confirm(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const typed = foldWord(String(new FormData(e.currentTarget).get('last') ?? ''));
    if (phrase && typed === foldWord(phrase.split('-').at(-1) ?? '')) {
      setConfirmed(true);
      await qc.invalidateQueries({ queryKey: ['me'] });
      await goToApp(noticeSlug);
    } else {
      setError(t('phrase.confirmMismatch'));
    }
  }

  return (
    <Page title={error && !phrase ? appName : t('phrase.welcomeTitle')}>
      {error ? <p role="alert" className="text-[color:var(--ui-alert-ink,inherit)]">{error}</p> : null}
      {phrase ? (
        <form onSubmit={confirm} className="space-y-4">
          <p>{t('phrase.yourPhrase')}</p>
          <p className="rounded bg-[var(--ui-card-bg,#f5f5f4)] p-4 font-mono text-xl tracking-wide text-[color:var(--ui-card-ink,inherit)]" aria-live="polite">{phrase.split('-').join(' · ')}</p>
          <p className="text-sm text-[color:var(--ui-card-muted,#44403c)]">{t('phrase.lostWarning')}</p>
          <label className="block">{t('phrase.confirmLabel')}<input name="last" required autoComplete="off" className="mt-1 min-h-11 w-full rounded border border-[var(--ui-secondary-line,#e5e7eb)] p-2" /></label>
          <p className="text-base">{t('phrase.aiNotice')}</p>
          <Button type="submit">{t('phrase.confirm')}</Button>
        </form>
      ) : null}
      {Notice ? <div className="mt-6"><ErrorBoundary fallback={() => null}><Notice /></ErrorBoundary></div> : null}
    </Page>
  );
}
