import { useEffect, useId, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useQueryClient } from '@tanstack/react-query';
import { LOCALES, isLocale, type Locale } from '@cortex/platform-core';
import { apiFetch, Button, ThemeSwitch, useChromeTheme } from '@cortex/platform-ui';
import { setLocale, useCommonT } from '@cortex/platform-i18n';
import { errorText, isAbort } from './errorText';
import { useMe } from './useMe';

const ring = 'ring-1 ring-[var(--chrome-line,#e7e5e4)]';
const focus = 'focus-visible:outline focus-visible:outline-2';

export function HeaderMenu({ onError }: { onError(message: string | null): void }) {
  const t = useCommonT();
  const { i18n } = useTranslation();
  const nav = useNavigate();
  const qc = useQueryClient();
  const me = useMe().data;
  const { themeClass, headerApp } = useChromeTheme();
  const [open, setOpen] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const panelId = useId();
  const current: Locale = isLocale(i18n.language) ? i18n.language : 'pl';
  const label = me ? (me.isAnonymous ? t('nav.guest') : me.name) : t('nav.menu');

  useEffect(() => {
    if (!open) return undefined;
    const onPointerDown = (e: Event) => {
      if (e.target instanceof Node && !root.current?.contains(e.target)) setOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [open]);

  useEffect(() => {
    if (!open) setConfirming(false);
  }, [open]);

  async function switchLocale(locale: Locale) {
    await setLocale(locale);
    document.documentElement.lang = locale;
  }

  async function signOut() {
    onError(null);
    try {
      await apiFetch('/api/auth/sign-out', { method: 'POST', json: {} });
      setOpen(false);
      qc.setQueryData(['me'], null);
      qc.removeQueries({ predicate: (q) => q.queryKey[0] !== 'me' });
      nav('/', { replace: true });
    } catch (err) {
      if (!isAbort(err)) onError(errorText(t, err));
    }
  }

  return (
    <div
      ref={root}
      className="relative"
      onKeyDown={(e) => {
        if (e.key !== 'Escape' || !open) return;
        setOpen(false);
        trigger.current?.focus();
      }}
    >
      <button
        ref={trigger}
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        aria-label={label}
        onClick={() => setOpen((v) => !v)}
        className={`inline-flex min-h-11 min-w-11 items-center justify-center gap-2 rounded px-2 ${ring} ${focus}`}
      >
        <svg aria-hidden="true" viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="12" cy="8" r="4" />
          <path d="M4 21a8 8 0 0 1 16 0" />
        </svg>
        <span className="hidden max-w-[10rem] truncate text-base sm:inline">{label}</span>
      </button>
      {open ? (
        <div
          id={panelId}
          className="absolute right-0 z-10 mt-1 flex w-72 max-w-[calc(100vw-2rem)] flex-col gap-3 rounded border border-[var(--chrome-line,#e7e5e4)] bg-[var(--chrome-bg,#fafaf9)] p-3 text-[var(--chrome-ink,#1c1917)] shadow-lg"
        >
          {headerApp?.isAdmin ? (
            <Link to={`/${headerApp.slug}/admin`} onClick={() => setOpen(false)} className={`flex min-h-11 w-full items-center justify-center rounded-md px-4 py-2 text-base font-medium ${ring} hover:bg-[var(--ui-secondary-hover-bg,#f5f5f4)] ${focus}`}>
              {t('nav.admin')}
            </Link>
          ) : null}
          <div role="group" aria-label={t('nav.language')} className="flex gap-1">
            {LOCALES.map((l) => (
              <button key={l} type="button" aria-pressed={l === current} onClick={() => void switchLocale(l)}
                className={`min-h-11 min-w-11 rounded px-2 py-1 text-base ${ring} aria-pressed:bg-[var(--chrome-pressed-bg,#1c1917)] aria-pressed:text-[var(--chrome-pressed-ink,#fafaf9)] ${focus}`}>
                {l.toUpperCase()}
              </button>
            ))}
          </div>
          {themeClass ? <ThemeSwitch /> : null}
          {me ? (
            confirming ? (
              <div className="flex flex-col gap-2" role="alertdialog" aria-label={t('nav.signOut')}>
                <span>{t('nav.signOutConfirm')}</span>
                <Button variant="danger" onClick={() => void signOut()}>{t('nav.signOutAnyway')}</Button>
                <Button variant="secondary" onClick={() => setConfirming(false)}>{t('nav.stay')}</Button>
              </div>
            ) : (
              <Button variant="secondary" onClick={() => (me.isAnonymous ? setConfirming(true) : void signOut())}>{t('nav.signOut')}</Button>
            )
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
