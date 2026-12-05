import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { apiFetch, ApiError, Button, Page } from '@cortex/platform-ui';
import { useCommonT } from '@cortex/platform-i18n';
import { errorText, isAbort } from '../errorText';

export function Login() {
  const t = useCommonT();
  const nav = useNavigate();
  const qc = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setPending(true);
    setError(null);
    try {
      await apiFetch('/api/auth/sign-in/email', { method: 'POST', json: { email: f.get('email'), password: f.get('password') } });
      await qc.invalidateQueries({ queryKey: ['me'] });
      nav('/');
    } catch (err) {
      if (isAbort(err)) return;
      const rejected = err instanceof ApiError && (err.status === 400 || err.status === 401);
      setError(rejected ? t('auth.failed') : errorText(t, err));
    } finally {
      setPending(false);
    }
  }
  return (
    <Page title={t('auth.title')}>
      <form onSubmit={submit} className="max-w-sm space-y-4">
        <label className="block">{t('auth.email')}<input name="email" type="email" required autoComplete="username" className="mt-1 w-full rounded border p-2" /></label>
        <label className="block">{t('auth.password')}<input name="password" type="password" required autoComplete="current-password" className="mt-1 w-full rounded border p-2" /></label>
        {error ? <p role="alert" className="text-red-700">{error}</p> : null}
        <Button type="submit" disabled={pending}>{t('auth.submit')}</Button>
      </form>
    </Page>
  );
}
