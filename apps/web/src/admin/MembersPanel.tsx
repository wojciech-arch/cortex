import { useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch, Button } from '@cortex/platform-ui';
import { useCommonT } from '@cortex/platform-i18n';
import { useMe } from '../useMe';
import { ErrorLine, useActionError } from './ErrorLine';

/** `canReset`: whether the server would accept a password reset of this row from the current actor. */
interface Member { userId: string; name: string; isAnonymous: boolean; role: string; canReset: boolean }
export interface MembersResponse { members: Member[]; anonymousCount: number }

export const membersKey = (slug: string) => ['admin', slug, 'members'];
export const fetchMembers = (slug: string) => apiFetch<MembersResponse>(`/api/admin/apps/${slug}/members`);

const ASSIGNABLE_ROLES = ['admin', 'member'];
const FIELD = 'min-h-11 w-full rounded border p-2 text-base';

/** Password plus confirmation; the confirmation input is named `passwordConfirm` so the form handler can compare the two. */
function PasswordFields() {
  const t = useCommonT();
  return (
    <>
      <input name="password" type="password" minLength={12} required placeholder={t('admin.password')} aria-label={t('admin.password')} autoComplete="new-password" className={FIELD} />
      <input name="passwordConfirm" type="password" minLength={12} required placeholder={t('admin.passwordConfirm')} aria-label={t('admin.passwordConfirm')} autoComplete="new-password" className={FIELD} />
    </>
  );
}

function ResetPasswordForm({ slug, userId, onDone }: { slug: string; userId: string; onDone: () => void }) {
  const t = useCommonT();
  const [mismatch, setMismatch] = useState(false);
  const save = useMutation({
    mutationFn: (password: string) => apiFetch(`/api/admin/apps/${slug}/members/${userId}/password`, { method: 'PUT', json: { password } }),
  });
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    save.reset();
    const mismatched = f.get('password') !== f.get('passwordConfirm');
    setMismatch(mismatched);
    if (!mismatched) save.mutate(String(f.get('password')));
  }
  if (save.isSuccess) {
    return (
      <div className="grid gap-3">
        <p role="status">{t('admin.passwordChanged')}</p>
        <Button variant="secondary" onClick={onDone} className="w-full sm:w-auto">{t('admin.cancel')}</Button>
      </div>
    );
  }
  return (
    <form onSubmit={submit} className="grid max-w-md gap-3">
      <PasswordFields />
      {mismatch ? <p role="alert" className="text-red-700">{t('admin.passwordMismatch')}</p> : null}
      <ErrorLine error={save.error} />
      <div className="grid gap-2 sm:flex">
        <Button type="submit" disabled={save.isPending} className="w-full sm:w-auto">{t('admin.savePassword')}</Button>
        <Button variant="secondary" onClick={onDone} className="w-full sm:w-auto">{t('admin.cancel')}</Button>
      </div>
    </form>
  );
}

export function MembersPanel({ slug }: { slug: string }) {
  const t = useCommonT();
  const me = useMe();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: membersKey(slug), queryFn: () => fetchMembers(slug) });
  const refresh = () => qc.invalidateQueries({ queryKey: membersKey(slug) });
  const errors = useActionError();
  const [confirming, setConfirming] = useState<string | null>(null);
  const [resetting, setResetting] = useState<string | null>(null);
  const setRole = useMutation({ ...errors.options, mutationFn: (v: { userId: string; role: string }) => apiFetch(`/api/admin/apps/${slug}/members/${v.userId}`, { method: 'PATCH', json: { role: v.role } }), onSuccess: refresh });
  const remove = useMutation({ ...errors.options, mutationFn: (userId: string) => apiFetch(`/api/admin/apps/${slug}/members/${userId}`, { method: 'DELETE' }), onSuccess: () => { setConfirming(null); return refresh(); } });
  const busy = setRole.isPending || remove.isPending;
  const [formError, setFormError] = useState<string | null>(null);
  const add = useMutation({
    mutationFn: (body: Record<string, string>) => apiFetch<{ attached?: boolean }>(`/api/admin/apps/${slug}/accounts`, { method: 'POST', json: body }),
    onSuccess: refresh,
  });
  const isSuperadmin = me.data?.isSuperadmin === true;

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    add.reset();
    if (f.get('password') !== f.get('passwordConfirm')) {
      setFormError(t('admin.passwordMismatch'));
      return;
    }
    setFormError(null);
    add.mutate(
      { email: String(f.get('email')), name: String(f.get('name')), password: String(f.get('password')), role: String(f.get('role')) },
      { onSuccess: () => form.reset() },
    );
  }

  return (
    <section className="space-y-6">
      <p>{t('admin.anonymousCount', { count: q.data?.anonymousCount ?? 0 })}</p>
      <ErrorLine error={errors.error} />
      <ul className="divide-y">
        {(q.data?.members ?? []).map((m) => (
          <li key={m.userId} className="grid gap-2 py-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span>{m.name}</span>
              {m.role === 'owner' || !isSuperadmin ? <span>{m.role}</span> : (
                <select aria-label={`${t('admin.role')}: ${m.name}`} value={m.role} disabled={busy} onChange={(e) => setRole.mutate({ userId: m.userId, role: e.target.value })} className="min-h-11 rounded border p-1 text-base">
                  {[...new Set([...ASSIGNABLE_ROLES, m.role])].map((r) => <option key={r} value={r}>{r}</option>)}
                </select>)}
            </div>
            {m.role === 'owner' || (!isSuperadmin && m.role !== 'member') ? null : (
              <div className="flex flex-wrap gap-2">
                {confirming === m.userId ? (
                  <>
                    <Button variant="danger" disabled={busy} onClick={() => remove.mutate(m.userId)}>{t('admin.confirmRemove')}</Button>
                    <Button variant="secondary" disabled={busy} onClick={() => setConfirming(null)}>{t('admin.cancel')}</Button>
                  </>
                ) : (
                  <>
                    {m.canReset ? (
                      <Button variant="secondary" disabled={busy} onClick={() => setResetting(resetting === m.userId ? null : m.userId)}>{t('admin.setPassword')}</Button>
                    ) : null}
                    <Button variant="danger" disabled={busy} onClick={() => setConfirming(m.userId)}>{t('admin.delete')}</Button>
                  </>
                )}
              </div>
            )}
            {resetting === m.userId ? <ResetPasswordForm slug={slug} userId={m.userId} onDone={() => setResetting(null)} /> : null}
          </li>
        ))}
      </ul>
      {me.data ? (
        <form onSubmit={submit} className="grid max-w-md gap-3">
          <h2 className="font-serif text-xl">{t('admin.addAccount')}</h2>
          <input name="email" type="email" required placeholder={t('admin.email')} aria-label={t('admin.email')} autoComplete="off" className={FIELD} />
          <input name="name" required placeholder={t('admin.name')} aria-label={t('admin.name')} className={FIELD} />
          <PasswordFields />
          <select name="role" aria-label={t('admin.role')} className={FIELD}>
            {(isSuperadmin ? ASSIGNABLE_ROLES : ['member']).map((r) => <option key={r} value={r}>{r}</option>)}
          </select>
          {formError ? <p role="alert" className="text-red-700">{formError}</p> : null}
          <ErrorLine error={add.error} />
          {add.data?.attached ? <p role="status">{t('admin.attached')}</p> : null}
          <Button type="submit" disabled={add.isPending} className="w-full sm:w-auto">{t('admin.addAccount')}</Button>
        </form>
      ) : null}
    </section>
  );
}
