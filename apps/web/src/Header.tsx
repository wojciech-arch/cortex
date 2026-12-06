import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useQueryClient } from '@tanstack/react-query';
import { LOCALES, isLocale, type Locale } from '@cortex/platform-core';
import { apiFetch, Button, ThemeSwitch, useChromeTheme } from '@cortex/platform-ui';
import { setLocale, useCommonT } from '@cortex/platform-i18n';
import { errorText, isAbort } from './errorText';
import { useMe } from './useMe';

export function Header() {
  const t = useCommonT();
  const { i18n } = useTranslation();
  const nav = useNavigate();
  const qc = useQueryClient();
  const me = useMe().data;
  const { themeClass } = useChromeTheme();
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const current: Locale = isLocale(i18n.language) ? i18n.language : 'pl';

  async function switchLocale(locale: Locale) {
    await setLocale(locale);
    document.documentElement.lang = locale;
  }

  async function signOut() {
    setError(null);
    try {
      await apiFetch('/api/auth/sign-out', { method: 'POST', json: {} });
      setConfirming(false);
      qc.setQueryData(['me'], null);
      qc.removeQueries({ predicate: (q) => q.queryKey[0] !== 'me' });
      nav('/', { replace: true });
    } catch (err) {
      if (!isAbort(err)) setError(errorText(t, err));
    }
  }

  return (
    <header className="flex flex-wrap items-center justify-end gap-3 border-b border-[var(--chrome-line,#e7e5e4)] bg-[var(--chrome-bg,#fafaf9)] px-4 py-2 text-sm text-[var(--chrome-ink,#1c1917)]">
      <div role="group" aria-label={t('nav.language')} className="flex gap-1">
        {LOCALES.map((l) => (
          <button key={l} type="button" aria-pressed={l === current} onClick={() => void switchLocale(l)}
            className="min-h-11 min-w-11 rounded px-2 py-1 ring-1 ring-[var(--chrome-line,#e7e5e4)] aria-pressed:bg-[var(--chrome-pressed-bg,#1c1917)] aria-pressed:text-[var(--chrome-pressed-ink,#fafaf9)] focus-visible:outline focus-visible:outline-2">
            {l.toUpperCase()}
          </button>
        ))}
      </div>
      {themeClass ? <ThemeSwitch /> : null}
      {me ? (
        confirming ? (
          <div className="flex flex-wrap items-center gap-2" role="alertdialog" aria-label={t('nav.signOut')}>
            <span>{t('nav.signOutConfirm')}</span>
            <Button variant="danger" onClick={() => void signOut()}>{t('nav.signOutAnyway')}</Button>
            <Button variant="secondary" onClick={() => setConfirming(false)}>{t('nav.stay')}</Button>
          </div>
        ) : (
          <Button variant="secondary" onClick={() => (me.isAnonymous ? setConfirming(true) : void signOut())}>{t('nav.signOut')}</Button>
        )
      ) : null}
      {error ? <p role="alert" className="text-red-700">{error}</p> : null}
    </header>
  );
}
