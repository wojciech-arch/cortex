import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch, Button } from '@cortex/platform-ui';
import { useCommonT } from '@cortex/platform-i18n';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ErrorLine, useActionError } from './ErrorLine';

interface TaskRow { task: string; tier: string; description: string; provider: string; modelId: string; source: string }
interface AiInfo { tasks: TaskRow[]; budgetUsd: number; spentUsd: number; usage: { task: string; calls: number; costUsd: number }[] }
const PROVIDERS = ['anthropic', 'openai', 'bedrock', 'gemini'];
const SOURCES = ['default', 'env', 'override'] as const;
const isSource = (s: string): s is (typeof SOURCES)[number] => (SOURCES as readonly string[]).includes(s);
const field = 'mt-1 block min-h-11 rounded border p-2 text-base';

/** App tasks are named in the app's namespace (`aiTasks.<task>`), platform tasks in common `admin.aiTask.<task>`. */
function useTaskText(slug: string) {
  const { i18n } = useTranslation();
  return (task: string, part: 'label' | 'description'): string | null => {
    const key = [`${slug}:aiTasks.${task}.${part}`, `common:admin.aiTask.${task}.${part}`].find((k) => i18n.exists(k));
    return key ? i18n.t(key) : null;
  };
}

export function AiPanel({ slug }: { slug: string }) {
  const t = useCommonT();
  const qc = useQueryClient();
  const key = ['admin', slug, 'ai'];
  const taskText = useTaskText(slug);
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
  const tasks = q.data.tasks;
  // An app that has not named its task yet falls back to the server's description, never to the raw id.
  const nameOf = (task: string) => taskText(task, 'label') ?? tasks.find((r) => r.task === task)?.description ?? task;
  return (
    <section className="space-y-6">
      <form onSubmit={(e) => { e.preventDefault(); budget.mutate(Number(new FormData(e.currentTarget).get('usd'))); }} className="flex items-end gap-3">
        <label className="text-sm">{t('admin.budget')}<input name="usd" type="number" min={0} step="0.01" required defaultValue={q.data.budgetUsd} className={`${field} w-32`} /></label>
        <Button type="submit" disabled={budget.isPending}>{t('admin.save')}</Button>
        <span className="text-sm">{t('admin.spent')}: ${q.data.spentUsd.toFixed(2)}</span>
      </form>
      {saved ? <p role="status" className="text-sm text-green-800">{t('admin.saved')}</p> : null}
      <ErrorLine error={errors.error} />
      {q.data.tasks.map((row) => (
        <form key={row.task} className="flex flex-wrap items-end gap-2 border-t pt-3"
          onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); const modelId = String(f.get('modelId')).trim(); if (modelId) override.mutate({ task: row.task, provider: String(f.get('provider')), modelId }); }}>
          <div className="w-full sm:w-48">
            <p className="text-base font-medium">{nameOf(row.task)}</p>
            <p className="text-sm text-stone-600">{taskText(row.task, 'description') ?? ''}</p>
          </div>
          <label className="text-sm">{t('admin.provider')}<select name="provider" defaultValue={row.provider} className={field}>{[...new Set([...PROVIDERS, row.provider])].map((p) => <option key={p}>{p}</option>)}</select></label>
          <label className="text-sm">{t('admin.model')}<input name="modelId" required defaultValue={row.modelId} className={field} /></label>
          <Button type="submit" disabled={override.isPending}>{t('admin.override')}</Button>
          {row.source === 'override' ? <Button type="button" variant="secondary" disabled={reset.isPending} onClick={() => reset.mutate(row.task)}>{t('admin.reset')}</Button> : null}
          <span className="text-sm text-stone-600">{isSource(row.source) ? t(`admin.aiSource.${row.source}`) : row.source}</span>
        </form>
      ))}
      <ul className="text-sm">{q.data.usage.map((u) => <li key={u.task}>{nameOf(u.task)}: {u.calls} · ${u.costUsd.toFixed(3)}</li>)}</ul>
    </section>
  );
}
