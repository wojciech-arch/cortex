import { useState, type FormEvent } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { apiFetch, Button, Page, type AppWeb } from '@cortex/platform-ui';
import { useCommonT } from '@cortex/platform-i18n';
import { errorText, isAbort } from '../errorText';
import { authReturn } from '../authReturn';
import { useAppTheme } from '../useAppTheme';

export function Restore({ apps }: { apps: Readonly<Record<string, () => Promise<{ default: AppWeb }>>> }) {
  const { slug = '' } = useParams();
  useAppTheme(apps, slug);
  const t = useCommonT();
  const nav = useNavigate();
  const { search } = useLocation();
  const qc = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setPending(true);
    setError(null);
    try {
      await apiFetch('/api/auth/phrase/restore', { method: 'POST', json: { phrase: String(new FormData(e.currentTarget).get('phrase') ?? '') } });
      qc.removeQueries({ predicate: (q) => q.queryKey[0] !== 'me' });
      await qc.invalidateQueries({ queryKey: ['me'] });
      const destination = authReturn(search, slug);
      nav(destination ?? `/${encodeURIComponent(slug)}`, { replace: destination !== null });
    } catch (err) {
      if (!isAbort(err)) setError(errorText(t, err));
    } finally {
      setPending(false);
    }
  }
  return (
    <Page title={t('phrase.restoreTitle')}>
      <form onSubmit={submit} className="max-w-md space-y-4">
        <label className="block">{t('phrase.restoreLabel')}<input name="phrase" required autoComplete="off" autoCapitalize="none" spellCheck={false} className="mt-1 min-h-11 w-full rounded border border-[var(--ui-secondary-line,#e5e7eb)] p-2 font-mono" /></label>
        {error ? <p role="alert" className="text-[color:var(--ui-alert-ink,#b91c1c)]">{error}</p> : null}
        <Button type="submit" disabled={pending}>{t('phrase.restore')}</Button>
      </form>
    </Page>
  );
}
