import { useId, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '@cortex/platform-ui';
import { api, type Rule, type RuleKind } from '../api';
import { useAporiaT } from '../t';
import { errorText, useLocale } from '../useLocale';
import { useFlash } from './useFlash';

const QUERY_KEY = ['aporia', 'admin', 'rules'];
const FIELD = 'mt-1 block min-h-11 w-full rounded border p-2 text-base';
const GROUP_TITLE = { principle: 'admin.rules.principles', manifest: 'admin.rules.manifest' } as const;
const RULE_LABEL = { principle: 'admin.rules.principleN', manifest: 'admin.rules.manifestN' } as const;

// Keyed on updatedAt by the caller: a save or a refetch remounts the uncontrolled fields with the server's text,
// while the form around them keeps its flash and error state.
function RuleFields({ rule }: { rule: Rule }) {
  const t = useAporiaT();
  return (
    <>
      <label className="block text-sm">{t('admin.rules.title')}
        <input name="title" defaultValue={rule.title} required maxLength={80} className={FIELD} />
      </label>
      <label className="block text-sm">{t('admin.rules.body')}
        <textarea name="body" defaultValue={rule.body} required maxLength={1500} rows={4} className={FIELD} />
      </label>
    </>
  );
}

function RuleForm({ rule }: { rule: Rule }) {
  const t = useAporiaT();
  const locale = useLocale();
  const qc = useQueryClient();
  const headingId = useId();
  const [saved, flash] = useFlash();
  const save = useMutation({
    mutationFn: (text: { title: string; body: string }) => api.saveRule(rule.id, text),
    onSuccess: async () => { await qc.invalidateQueries({ queryKey: QUERY_KEY }); flash(); },
  });
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    save.mutate({ title: String(f.get('title') ?? ''), body: String(f.get('body') ?? '') });
  }
  return (
    <form onSubmit={submit} aria-labelledby={headingId} className="space-y-3 rounded-lg border bg-white p-4">
      <h3 id={headingId} className="text-sm font-medium uppercase tracking-wide text-stone-600">{t(RULE_LABEL[rule.kind], { n: rule.position })}</h3>
      <RuleFields key={rule.updatedAt ?? 'seed'} rule={rule} />
      {rule.updatedAt ? (
        <p className="text-sm text-stone-600">
          {t('admin.rules.lastChange', {
            date: new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(rule.updatedAt)),
            who: rule.updatedByName ?? t('admin.rules.deletedUser'),
          })}
        </p>
      ) : null}
      {save.isError ? <p role="alert" className="text-base text-red-700">{errorText(save.error, t)}</p> : null}
      {saved ? <p role="status" className="text-base">{t('admin.saved')}</p> : null}
      <Button type="submit" disabled={save.isPending} className="min-h-11 w-full text-base sm:w-auto">
        {save.isPending ? t('admin.saving') : t('admin.save')}
      </Button>
    </form>
  );
}

function RuleGroup({ kind, rules }: { kind: RuleKind; rules: Rule[] }) {
  const t = useAporiaT();
  const headingId = useId();
  return (
    <section aria-labelledby={headingId} className="space-y-4">
      <h2 id={headingId} className="text-lg font-medium">{t(GROUP_TITLE[kind], { n: rules.length })}</h2>
      {rules.map((r) => <RuleForm key={r.id} rule={r} />)}
    </section>
  );
}

export function RulesAdmin() {
  const t = useAporiaT();
  const lockedId = useId();
  const q = useQuery({ queryKey: QUERY_KEY, queryFn: api.adminRules });
  if (q.isError) return <p role="alert" className="text-base text-red-700">{errorText(q.error, t)}</p>;
  if (!q.data) return null;
  const { safeguards, rules } = q.data;
  return (
    <div className="max-w-2xl space-y-8">
      <section aria-labelledby={lockedId} className="space-y-3 rounded-lg border border-stone-300 bg-stone-100 p-4">
        <h2 id={lockedId} className="text-lg font-medium">{t('admin.rules.safeguardsTitle')}</h2>
        <ol className="list-decimal space-y-2 pl-5 text-base">
          {safeguards.map((s) => <li key={s}>{s}</li>)}
        </ol>
        <p className="text-sm text-stone-600">{t('admin.rules.safeguardsNote')}</p>
      </section>
      <RuleGroup kind="principle" rules={rules.filter((r) => r.kind === 'principle')} />
      <RuleGroup kind="manifest" rules={rules.filter((r) => r.kind === 'manifest')} />
    </div>
  );
}
