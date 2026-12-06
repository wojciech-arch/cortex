import { useRef, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiError, apiFetch, Button } from '@cortex/platform-ui';
import { useCommonT } from '@cortex/platform-i18n';
import { ErrorLine, useActionError } from './ErrorLine';

interface Link { id: string; label: string; maxUses: number | null; uses: number; expiresAt: string | null; revokedAt: string | null; createdAt: string; status: LinkStatus; copyable?: boolean }
type LinkStatus = 'active' | 'used-up' | 'expired' | 'revoked';
interface Banner { id: number; url: string; copy: CopyState }
const localDate = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
type CopyState = 'idle' | 'copied' | 'failed';
type RowProblem = { kind: 'gone' } | { kind: 'error'; error: unknown };
const BADGE: Record<LinkStatus, string> = {
  active: 'bg-emerald-100 text-emerald-900', 'used-up': 'bg-stone-200 text-stone-800', expired: 'bg-amber-100 text-amber-900', revoked: 'bg-red-100 text-red-900',
};

export function LinksPanel({ slug }: { slug: string }) {
  const t = useCommonT();
  const qc = useQueryClient();
  const key = ['admin', slug, 'links'];
  const list = useQuery({ queryKey: key, queryFn: () => apiFetch<{ links: Link[] }>(`/api/admin/apps/${slug}/share-links`) });
  // Held in component state only: the URL embeds the one-time token and must not reach storage, logs or the query cache.
  const [banners, setBanners] = useState<Banner[]>([]);
  const nextBannerId = useRef(0);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [copied, setCopied] = useState<ReadonlySet<string>>(new Set());
  const [rowProblem, setRowProblem] = useState<Record<string, RowProblem>>({});
  const errors = useActionError();
  const create = useMutation({
    ...errors.options,
    mutationFn: (body: { label: string; maxUses: number | null; expiresAt: string | null }) =>
      apiFetch<{ url: string }>(`/api/admin/apps/${slug}/share-links`, { method: 'POST', json: body }),
    onSuccess: async (r) => { setBanners((b) => [...b, { id: nextBannerId.current++, url: r.url, copy: 'idle' }]); await qc.invalidateQueries({ queryKey: key }); },
  });
  const revoke = useMutation({
    ...errors.options,
    mutationFn: (id: string) => apiFetch(`/api/admin/apps/${slug}/share-links/${id}`, { method: 'DELETE' }),
    onSuccess: () => { setConfirming(null); return qc.invalidateQueries({ queryKey: key }); },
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

  async function copyUrl(banner: Banner) {
    let copy: CopyState = 'copied';
    try {
      await navigator.clipboard.writeText(banner.url);
    } catch {
      copy = 'failed';
    }
    setBanners((all) => all.map((b) => (b.id === banner.id ? { ...b, copy } : b)));
  }

  // The clipboard write starts inside the click (Safari drops it after an awaited fetch); a Promise-backed ClipboardItem lets it wait for the URL.
  async function copyRowUrl(id: string) {
    setRowProblem(({ [id]: _cleared, ...rest }) => rest);
    let url: string | null = null;
    let fetchError: unknown = null;
    const urlPromise = apiFetch<{ url: string }>(`/api/admin/apps/${slug}/share-links/${id}/url`).then(
      (r) => { url = r.url; return r.url; },
      (e: unknown) => { fetchError = e; throw e; },
    );
    try {
      if (typeof ClipboardItem !== 'undefined' && navigator.clipboard.write) {
        const blob = urlPromise.then((u) => new Blob([u], { type: 'text/plain' }));
        await navigator.clipboard.write([new ClipboardItem({ 'text/plain': blob })]);
      } else {
        await navigator.clipboard.writeText(await urlPromise);
      }
      setCopied((all) => new Set(all).add(id));
    } catch (e) {
      if (url !== null) {
        const manual = url;
        setBanners((b) => [...b, { id: nextBannerId.current++, url: manual, copy: 'failed' }]);
        return;
      }
      const cause = fetchError ?? e;
      if (cause instanceof ApiError && cause.status === 404 && cause.code === 'not-copyable') {
        setRowProblem((all) => ({ ...all, [id]: { kind: 'gone' } }));
        await qc.invalidateQueries({ queryKey: key });
      } else {
        setRowProblem((all) => ({ ...all, [id]: { kind: 'error', error: cause } }));
      }
    }
  }

  return (
    <section className="space-y-6">
      <form onSubmit={submit} className="flex flex-wrap items-end gap-3">
        <label className="block text-sm">{t('admin.label')}<input name="label" required maxLength={80} className="mt-1 block min-h-11 rounded border p-2" /></label>
        <label className="block text-sm">{t('admin.maxUses')}<input name="maxUses" type="number" min={1} step={1} placeholder={t('admin.unlimited')} className="mt-1 block min-h-11 w-28 rounded border p-2" /></label>
        <label className="block text-sm">{t('admin.expiresAt')}<input name="expiresAt" type="date" min={localDate(new Date())} className="mt-1 block min-h-11 rounded border p-2" /></label>
        <Button type="submit" disabled={create.isPending}>{t('admin.createLink')}</Button>
      </form>
      <ErrorLine error={errors.error ?? list.error} />
      {banners.map((b) => (
        <div key={b.id} role="status" className="space-y-2 rounded border border-amber-400 bg-amber-50 p-3">
          <p className="text-sm">{t('admin.copyOnce')}</p>
          <code className="block break-all">{b.url}</code>
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" onClick={() => void copyUrl(b)}>{b.copy === 'copied' ? t('admin.copied') : t('admin.copy')}</Button>
            <Button variant="secondary" onClick={() => setBanners((all) => all.filter((x) => x.id !== b.id))}>{t('admin.dismiss')}</Button>
          </div>
          {b.copy === 'failed' ? <p role="alert" className="text-sm text-red-700">{t('admin.copyFailed')}</p> : null}
        </div>
      ))}
      <table className="block w-full text-sm md:table">
        <thead className="max-md:sr-only">
          <tr className="text-left md:table-row">
            <th scope="col" className="py-2 pr-2 font-medium">{t('admin.label')}</th>
            <th scope="col" className="pr-2 font-medium">{t('admin.uses')}</th>
            <th scope="col" className="pr-2 font-medium">{t('admin.expiresAt')}</th>
            <th scope="col" className="pr-2 font-medium">{t('admin.status')}</th>
            <th scope="col"><span className="sr-only" /></th>
          </tr>
        </thead>
        <tbody className="block md:table-row-group">
          {(list.data?.links ?? []).map((l) => (
            <tr key={l.id} className="block space-y-1 border-t py-2 md:table-row md:space-y-0 md:py-0">
              <td className="block font-medium md:table-cell md:py-2 md:pr-2 md:font-normal">{l.label}</td>
              <td className="block md:table-cell md:pr-2"><span className="md:hidden">{t('admin.uses')}: </span>{l.uses} / {l.maxUses ?? '∞'}</td>
              <td className="block md:table-cell md:pr-2"><span className="md:hidden">{t('admin.expiresAt')}: </span>{l.expiresAt?.slice(0, 10) ?? '—'}</td>
              <td className="block md:table-cell md:pr-2"><span className={`rounded px-2 py-1 ${BADGE[l.status]}`}>{t(`admin.linkStatus.${l.status}`)}</span></td>
              <td className="block pt-1 md:table-cell md:py-1 md:text-right">
                {l.status !== 'active' ? null : confirming === l.id ? (
                  <div className="flex flex-wrap gap-2 md:justify-end">
                    <Button variant="danger" disabled={revoke.isPending} onClick={() => revoke.mutate(l.id)}>{t('admin.confirmRevoke')}</Button>
                    <Button variant="secondary" disabled={revoke.isPending} onClick={() => setConfirming(null)}>{t('admin.cancel')}</Button>
                  </div>
                ) : (
                  <div className="flex flex-wrap gap-2 md:justify-end">
                    {l.copyable ? (
                      <Button variant="secondary" onClick={() => void copyRowUrl(l.id)}>{copied.has(l.id) ? t('admin.copied') : t('admin.copyLink')}</Button>
                    ) : null}
                    <Button variant="secondary" disabled={revoke.isPending} onClick={() => setConfirming(l.id)}>{t('admin.revoke')}</Button>
                  </div>
                )}
                {rowProblem[l.id]?.kind === 'gone' ? <p role="alert" className="mt-1 text-sm text-red-700">{t('admin.copyLinkGone')}</p> : null}
                {rowProblem[l.id]?.kind === 'error' ? <ErrorLine error={(rowProblem[l.id] as { error: unknown }).error} /> : null}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
