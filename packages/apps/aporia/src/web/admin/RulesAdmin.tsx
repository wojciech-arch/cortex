import { useId, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { LOCALES, type Locale } from '@cortex/platform-core';
import { Button } from '@cortex/platform-ui';
import { api, type Rule, type RuleKind, type RuleText } from '../api';
import { useAporiaT } from '../t';
import { errorText, useLocale } from '../useLocale';
import { FIELD_CLASS, FieldWithSource } from './FieldWithSource';
import { TranslationPicker } from './TranslationPicker';
import { useFlash } from './useFlash';

const QUERY_KEY = ['aporia', 'admin', 'rules'];
const GROUP_TITLE = { principle: 'admin.rules.principles', manifest: 'admin.rules.manifest' } as const;
const RULE_LABEL = { principle: 'admin.rules.principleN', manifest: 'admin.rules.manifestN' } as const;

// Keyed on language and updatedAt by the caller: a save or a refetch remounts the uncontrolled fields with the server's text,
// while the form around them keeps its flash and error state.
function RuleFields({ rule, locale, main }: { rule: Rule; locale: Locale; main: Locale }) {
  const t = useAporiaT();
  const isMain = locale === main;
  const own = rule.texts[locale];
  return (
    <>
      <FieldWithSource label={t('admin.rules.title')} source={isMain ? undefined : rule.title}>
        <input name="title" defaultValue={own?.title ?? ''} required={isMain} maxLength={80} className={FIELD_CLASS} />
      </FieldWithSource>
      <FieldWithSource label={t('admin.rules.body')} source={isMain ? undefined : rule.body}>
        <textarea name="body" defaultValue={own?.body ?? ''} required={isMain} maxLength={1500} rows={4} className={FIELD_CLASS} />
      </FieldWithSource>
    </>
  );
}

function RuleForm({ rule, main }: { rule: Rule; main: Locale }) {
  const t = useAporiaT();
  const uiLocale = useLocale();
  const qc = useQueryClient();
  const headingId = useId();
  const [locale, setLocale] = useState<Locale>(main);
  const [saved, flash] = useFlash();
  const save = useMutation({
    mutationFn: (v: { locale: Locale; text: RuleText }) => api.saveRuleText(rule.id, v.locale, v.text),
    onSuccess: async () => { await qc.invalidateQueries({ queryKey: QUERY_KEY }); flash(); },
  });
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    save.mutate({ locale, text: { title: String(f.get('title') ?? ''), body: String(f.get('body') ?? '') } });
  }
  return (
    <form onSubmit={submit} aria-labelledby={headingId} className="space-y-3 rounded-lg border bg-white p-4">
      <h3 id={headingId} className="text-sm font-medium uppercase tracking-wide text-stone-600">{t(RULE_LABEL[rule.kind], { n: rule.position })}</h3>
      <TranslationPicker value={locale} locales={LOCALES} main={main} states={rule.translations} onChange={(l) => { save.reset(); setLocale(l); }} />
      <RuleFields key={`${locale}:${rule.updatedAt ?? 'seed'}`} rule={rule} locale={locale} main={main} />
      {rule.updatedAt ? (
        <p className="text-sm text-stone-600">
          {t('admin.rules.lastChange', {
            date: new Intl.DateTimeFormat(uiLocale, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(rule.updatedAt)),
            who: rule.updatedByName ?? t('admin.rules.deletedUser'),
          })}
        </p>
      ) : null}
      {save.isError ? <p role="alert" className="text-base text-red-700">{errorText(save.error, t)}</p> : null}
      {saved ? <p role="status" className="text-base">{t('admin.saved')}</p> : null}
      <Button type="submit" disabled={save.isPending} className="w-full sm:w-auto">
        {save.isPending ? t('admin.saving') : t('admin.save')}
      </Button>
    </form>
  );
}

function RuleGroup({ kind, rules, main }: { kind: RuleKind; rules: Rule[]; main: Locale }) {
  const t = useAporiaT();
  const headingId = useId();
  return (
    <section aria-labelledby={headingId} className="space-y-4">
      <h2 id={headingId} className="text-lg font-medium">{t(GROUP_TITLE[kind], { n: rules.length })}</h2>
      {rules.map((r) => <RuleForm key={r.id} rule={r} main={main} />)}
    </section>
  );
}

export function RulesAdmin() {
  const t = useAporiaT();
  const lockedId = useId();
  const q = useQuery({ queryKey: QUERY_KEY, queryFn: api.adminRules });
  if (q.isError) return <p role="alert" className="text-base text-red-700">{errorText(q.error, t)}</p>;
  if (!q.data) return null;
  const { safeguards, rules, mainLanguage } = q.data;
  return (
    <div className="max-w-2xl space-y-8">
      <section aria-labelledby={lockedId} className="space-y-3 rounded-lg border border-stone-300 bg-stone-100 p-4">
        <h2 id={lockedId} className="text-lg font-medium">{t('admin.rules.safeguardsTitle')}</h2>
        <ol className="list-decimal space-y-2 pl-5 text-base">
          {safeguards.map((s) => <li key={s}>{s}</li>)}
        </ol>
        <p className="text-sm text-stone-600">{t('admin.rules.safeguardsNote')}</p>
      </section>
      <RuleGroup kind="principle" rules={rules.filter((r) => r.kind === 'principle')} main={mainLanguage} />
      <RuleGroup kind="manifest" rules={rules.filter((r) => r.kind === 'manifest')} main={mainLanguage} />
    </div>
  );
}
