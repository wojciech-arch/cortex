import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useQueryClient } from '@tanstack/react-query';
import { isLocale } from '@cortex/platform-core';
import { apiFetch, Button, Page, type AppWeb } from '@cortex/platform-ui';
import { addAppNamespace, useCommonT } from '@cortex/platform-i18n';
import { errorText, isAbort } from '../errorText';

export function Welcome({ apps }: { apps: Readonly<Record<string, () => Promise<{ default: AppWeb }>>> }) {
  const { slug = '' } = useParams();
  const [params] = useSearchParams();
  const t = useCommonT();
  const { i18n } = useTranslation();
  const nav = useNavigate();
  const qc = useQueryClient();
  const [phrase, setPhrase] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [Notice, setNotice] = useState<AppWeb['welcomeNotice']>();
  const started = useRef(false);

  useEffect(() => {
    const load = apps[slug];
    if (!load) return;
    // The notice renders with the app's namespace, so the namespace must be loaded first.
    void load()
      .then(async (m) => {
        await addAppNamespace(slug, m.default.locales, isLocale(i18n.language) ? i18n.language : 'pl');
        setNotice(() => m.default.welcomeNotice);
      })
      .catch(() => setNotice(undefined));
  }, [apps, slug, i18n.language]);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const token = params.get('t') ?? '';
    apiFetch<{ phrase: string }>('/api/auth/phrase/join', { method: 'POST', json: { token, locale: isLocale(i18n.language) ? i18n.language : 'pl' } })
      .then((r) => setPhrase(r.phrase))
      .catch((e: unknown) => { if (!isAbort(e)) setError(errorText(t, e)); });
  }, [params, i18n.language, t]);

  async function confirm(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const typed = String(new FormData(e.currentTarget).get('last') ?? '').trim().toLowerCase();
    if (phrase && typed === phrase.split('-').at(-1)) {
      await qc.invalidateQueries({ queryKey: ['me'] });
      nav(`/${slug}`);
    } else {
      setError(t('phrase.confirmMismatch'));
    }
  }

  return (
    <Page title={t('phrase.welcomeTitle')}>
      {Notice ? <div className="mb-6"><Notice /></div> : null}
      {error ? <p role="alert">{error}</p> : null}
      {phrase ? (
        <form onSubmit={confirm} className="space-y-4">
          <p>{t('phrase.yourPhrase')}</p>
          <p className="rounded bg-stone-100 p-4 font-mono text-xl tracking-wide" aria-live="polite">{phrase.split('-').join(' · ')}</p>
          <p className="text-sm text-stone-700">{t('phrase.lostWarning')}</p>
          <label className="block">{t('phrase.confirmLabel')}<input name="last" required autoComplete="off" className="mt-1 w-full rounded border p-2" /></label>
          <Button type="submit">{t('phrase.confirm')}</Button>
        </form>
      ) : null}
    </Page>
  );
}
