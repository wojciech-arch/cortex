import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch, Button } from '@cortex/platform-ui';
import { useCommonT } from '@cortex/platform-i18n';
import { useState } from 'react';
import { ErrorLine, useActionError } from './ErrorLine';

interface TaskRow { task: string; tier: string; description: string; provider: string; modelId: string; source: string }
interface AiInfo { tasks: TaskRow[]; budgetUsd: number; spentUsd: number; usage: { task: string; calls: number; costUsd: number }[] }
const PROVIDERS = ['anthropic', 'openai', 'bedrock', 'gemini'];

export function AiPanel({ slug }: { slug: string }) {
  const t = useCommonT();
  const qc = useQueryClient();
  const key = ['admin', slug, 'ai'];
  const q = useQuery({ queryKey: key, queryFn: () => apiFetch<AiInfo>(`/api/admin/apps/${slug}/ai`) });
  const refresh = () => qc.invalidateQueries({ queryKey: key });
  const errors = useActionError();
  const [saved, setSaved] = useState(false);
  const override = useMutation({ ...errors.options, mutationFn: (b: { task: string; provider: string; modelId: string }) => apiFetch(`/api/admin/apps/${slug}/ai/override`, { method: 'PUT', json: b }), onSuccess: refresh });
  const reset = useMutation({ ...errors.options, mutationFn: (task: string) => apiFetch(`/api/admin/apps/${slug}/ai/override/${task}`, { method: 'DELETE' }), onSuccess: refresh });
  const budget = useMutation({
    ...errors.options,
    onMutate: () => { errors.options.onMutate(); setSaved(false); },
    mutationFn: (monthlyUsd: number) => apiFetch(`/api/admin/apps/${slug}/ai/budget`, { method: 'PUT', json: { monthlyUsd } }),
    onSuccess: async () => { setSaved(true); await refresh(); },
  });
  if (!q.data) return q.error ? <ErrorLine error={q.error} /> : <p aria-label={t('admin.loading')} aria-busy="true">…</p>;
  return (
    <section className="space-y-6">
      <form onSubmit={(e) => { e.preventDefault(); budget.mutate(Number(new FormData(e.currentTarget).get('usd'))); }} className="flex items-end gap-3">
        <label className="text-sm">{t('admin.budget')}<input name="usd" type="number" min={0} step="0.01" required defaultValue={q.data.budgetUsd} className="mt-1 block w-32 rounded border p-2" /></label>
        <Button type="submit" disabled={budget.isPending}>{t('admin.save')}</Button>
        <span className="text-sm">{t('admin.spent')}: ${q.data.spentUsd.toFixed(2)}</span>
      </form>
      {saved ? <p role="status" className="text-sm text-green-800">{t('admin.saved')}</p> : null}
      <ErrorLine error={errors.error} />
      {q.data.tasks.map((row) => (
        <form key={row.task} className="flex flex-wrap items-end gap-2 border-t pt-3"
          onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); const modelId = String(f.get('modelId')).trim(); if (modelId) override.mutate({ task: row.task, provider: String(f.get('provider')), modelId }); }}>
          <span className="w-40 text-sm"><b>{row.task}</b><br />{row.description}</span>
          <label className="text-sm">{t('admin.provider')}<select name="provider" defaultValue={row.provider} className="mt-1 block rounded border p-2">{[...new Set([...PROVIDERS, row.provider])].map((p) => <option key={p}>{p}</option>)}</select></label>
          <label className="text-sm">{t('admin.model')}<input name="modelId" required defaultValue={row.modelId} className="mt-1 block rounded border p-2" /></label>
          <Button type="submit" disabled={override.isPending}>{t('admin.override')}</Button>
          {row.source === 'override' ? <Button type="button" variant="secondary" disabled={reset.isPending} onClick={() => reset.mutate(row.task)}>{t('admin.reset')}</Button> : null}
          <span className="text-xs text-stone-500">{row.source}</span>
        </form>
      ))}
      <ul className="text-sm">{q.data.usage.map((u) => <li key={u.task}>{u.task}: {u.calls} · ${u.costUsd.toFixed(3)}</li>)}</ul>
    </section>
  );
}
