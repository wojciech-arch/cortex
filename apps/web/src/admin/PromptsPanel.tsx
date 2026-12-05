import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch, Button } from '@cortex/platform-ui';
import { useCommonT } from '@cortex/platform-i18n';
import { ErrorLine, useActionError } from './ErrorLine';

interface Version { version: number; body: string; createdAt: string; active: boolean }
interface TestResult { scenarioId: string; title: string; kind: 'ok' | 'crisis' | 'error'; text: string }

export function PromptsPanel({ slug }: { slug: string }) {
  const t = useCommonT();
  const qc = useQueryClient();
  const key = ['admin', slug, 'prompts'];
  const q = useQuery({ queryKey: key, queryFn: () => apiFetch<{ prompts: { key: string; versions: Version[] }[] }>(`/api/admin/apps/${slug}/prompts`) });
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [results, setResults] = useState<{ key: string; items: TestResult[] } | null>(null);
  const errors = useActionError();
  const refresh = () => qc.invalidateQueries({ queryKey: key });
  const save = useMutation({ ...errors.options, mutationFn: (v: { key: string; body: string }) => apiFetch(`/api/admin/apps/${slug}/prompts/${v.key}`, { method: 'POST', json: { body: v.body } }), onSuccess: refresh });
  const activate = useMutation({ ...errors.options, mutationFn: (v: { key: string; version: number }) => apiFetch(`/api/admin/apps/${slug}/prompts/${v.key}/activate`, { method: 'POST', json: { version: v.version } }), onSuccess: refresh });
  const test = useMutation({
    ...errors.options,
    onMutate: () => { errors.options.onMutate(); setResults(null); },
    mutationFn: (v: { key: string; body: string }) => apiFetch<{ results: TestResult[] }>(`/api/admin/apps/${slug}/prompts/${v.key}/test`, { method: 'POST', json: { body: v.body } }),
    onSuccess: (r, v) => setResults({ key: v.key, items: r.results }),
  });

  return (
    <section className="space-y-8">
      <ErrorLine error={q.error ?? errors.error} />
      {q.isPending ? <p aria-label={t('admin.loading')} aria-busy="true">…</p> : null}
      {(q.data?.prompts ?? []).map((p) => {
        const active = p.versions.find((v) => v.active);
        const draft = drafts[p.key] ?? active?.body ?? '';
        return (
          <div key={p.key} className="space-y-3">
            <h2 className="font-serif text-xl">{p.key}</h2>
            <textarea aria-label={p.key} value={draft} onChange={(e) => setDrafts({ ...drafts, [p.key]: e.target.value })} rows={14} className="w-full rounded border p-2 font-mono text-sm" />
            <div className="flex gap-2">
              <Button disabled={save.isPending || !draft.trim()} onClick={() => save.mutate({ key: p.key, body: draft })}>{t('admin.newVersion')}</Button>
              <Button variant="secondary" disabled={test.isPending || !draft.trim()} onClick={() => test.mutate({ key: p.key, body: draft })}>{t('admin.testScenarios')}</Button>
            </div>
            {results?.key === p.key ? (
              <div data-prompt={p.key} className="space-y-3">
                {results.items.map((r) => (
                  <article key={r.scenarioId} className="rounded border p-3">
                    <h3 className="font-medium">{r.title} · {r.kind}</h3>
                    <p className="whitespace-pre-wrap text-sm">{r.text}</p>
                  </article>
                ))}
              </div>
            ) : null}
            <ul className="text-sm">
              {p.versions.map((v) => (
                <li key={v.version} className="flex items-center gap-3 border-t py-1">
                  <span>v{v.version} · {v.createdAt.slice(0, 16).replace('T', ' ')}</span>
                  {v.active ? <b>{t('admin.active')}</b> : <Button variant="secondary" disabled={activate.isPending} onClick={() => activate.mutate({ key: p.key, version: v.version })}>{t('admin.activate')}</Button>}
                  <Button variant="secondary" aria-label={`${t('admin.versions')} v${v.version}`} onClick={() => setDrafts({ ...drafts, [p.key]: v.body })}>↺</Button>
                </li>
              ))}
            </ul>
          </div>
        );
      })}
    </section>
  );
}
