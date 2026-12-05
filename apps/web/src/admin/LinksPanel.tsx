import { useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch, Button } from '@cortex/platform-ui';
import { useCommonT } from '@cortex/platform-i18n';
import { ErrorLine, useActionError } from './ErrorLine';

interface Link { id: string; label: string; maxUses: number | null; uses: number; expiresAt: string | null; revokedAt: string | null; createdAt: string }
const localDate = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
type CopyState = 'idle' | 'copied' | 'failed';

export function LinksPanel({ slug }: { slug: string }) {
  const t = useCommonT();
  const qc = useQueryClient();
  const key = ['admin', slug, 'links'];
  const list = useQuery({ queryKey: key, queryFn: () => apiFetch<{ links: Link[] }>(`/api/admin/apps/${slug}/share-links`) });
  // Held in component state only: the URL embeds the one-time token and must not reach storage, logs or the query cache.
  const [created, setCreated] = useState<string | null>(null);
  const [copy, setCopy] = useState<CopyState>('idle');
  const errors = useActionError();
  const create = useMutation({
    ...errors.options,
    mutationFn: (body: { label: string; maxUses: number | null; expiresAt: string | null }) =>
      apiFetch<{ url: string }>(`/api/admin/apps/${slug}/share-links`, { method: 'POST', json: body }),
    onSuccess: async (r) => { setCopy('idle'); setCreated(r.url); await qc.invalidateQueries({ queryKey: key }); },
  });
  const revoke = useMutation({
    ...errors.options,
    mutationFn: (id: string) => apiFetch(`/api/admin/apps/${slug}/share-links/${id}`, { method: 'DELETE' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: key }),
  });

  function endOfLocalDay(date: string): Date {
    const [y = 0, m = 1, d = 1] = date.split('-').map(Number);
    return new Date(y, m - 1, d, 23, 59, 59, 999);
  }

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const max = String(f.get('maxUses') ?? '').trim();
    const exp = String(f.get('expiresAt') ?? '').trim();
    create.mutate({ label: String(f.get('label') ?? ''), maxUses: max ? Number(max) : null, expiresAt: exp ? endOfLocalDay(exp).toISOString() : null });
  }

  async function copyUrl(url: string) {
    try {
      await navigator.clipboard.writeText(url);
      setCopy('copied');
    } catch {
      setCopy('failed');
    }
  }

  return (
    <section className="space-y-6">
      <form onSubmit={submit} className="flex flex-wrap items-end gap-3">
        <label className="block text-sm">{t('admin.label')}<input name="label" required maxLength={80} className="mt-1 block rounded border p-2" /></label>
        <label className="block text-sm">{t('admin.maxUses')}<input name="maxUses" type="number" min={1} step={1} placeholder={t('admin.unlimited')} className="mt-1 block w-28 rounded border p-2" /></label>
        <label className="block text-sm">{t('admin.expiresAt')}<input name="expiresAt" type="date" min={localDate(new Date())} className="mt-1 block rounded border p-2" /></label>
        <Button type="submit" disabled={create.isPending}>{t('admin.createLink')}</Button>
      </form>
      <ErrorLine error={errors.error ?? list.error} />
      {created ? (
        <div role="status" className="space-y-2 rounded border border-amber-400 bg-amber-50 p-3">
          <p className="text-sm">{t('admin.copyOnce')}</p>
          <code className="block break-all">{created}</code>
          <Button variant="secondary" onClick={() => void copyUrl(created)}>{copy === 'copied' ? t('admin.copied') : t('admin.copy')}</Button>
          {copy === 'failed' ? <p role="alert" className="text-sm text-red-700">{t('admin.copyFailed')}</p> : null}
        </div>
      ) : null}
      <table className="w-full text-sm">
        <tbody>
          {(list.data?.links ?? []).map((l) => (
            <tr key={l.id} className="border-t">
              <td className="py-2">{l.label}</td>
              <td>{l.uses} / {l.maxUses ?? '∞'}</td>
              <td>{l.expiresAt?.slice(0, 10) ?? '—'}</td>
              <td className="text-right">{l.revokedAt ? '—' : <Button variant="secondary" disabled={revoke.isPending} onClick={() => revoke.mutate(l.id)}>{t('admin.revoke')}</Button>}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
