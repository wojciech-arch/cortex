import { useState, type FormEvent } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { apiFetch, Button, Page } from '@cortex/platform-ui';
import { useCommonT } from '@cortex/platform-i18n';
import { errorText, isAbort } from '../errorText';

export function Restore() {
  const { slug = '' } = useParams();
  const t = useCommonT();
  const nav = useNavigate();
  const qc = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    try {
      await apiFetch('/api/auth/phrase/restore', { method: 'POST', json: { phrase: String(new FormData(e.currentTarget).get('phrase') ?? '') } });
      await qc.invalidateQueries({ queryKey: ['me'] });
      nav(`/${slug}`);
    } catch (err) {
      if (!isAbort(err)) setError(errorText(t, err));
    }
  }
  return (
    <Page title={t('phrase.restoreTitle')}>
      <form onSubmit={submit} className="max-w-md space-y-4">
        <label className="block">{t('phrase.restoreLabel')}<input name="phrase" required autoComplete="off" autoCapitalize="none" spellCheck={false} className="mt-1 w-full rounded border p-2 font-mono" /></label>
        {error ? <p role="alert" className="text-red-700">{error}</p> : null}
        <Button type="submit">{t('phrase.restore')}</Button>
      </form>
    </Page>
  );
}
