import { useId, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { LOCALES, type Locale } from '@cortex/platform-core';
import { Button } from '@cortex/platform-ui';
import { api, type Rule, type RuleKind, type RuleText } from '../api';
import { useAporiaT } from '../t';
import { errorText, useLocale } from '../useLocale';
import { AdminDisclosure } from './AdminDisclosure';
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

const ICON_BUTTON = 'min-h-11 min-w-11 rounded-md text-base ring-1 ring-stone-300 hover:bg-stone-100 disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2';

function RuleForm({ rule, number, isFirst, isLast, main }: { rule: Rule; number: number; isFirst: boolean; isLast: boolean; main: Locale }) {
  const t = useAporiaT();
  const uiLocale = useLocale();
  const qc = useQueryClient();
  const titleId = useId();
  const [locale, setLocale] = useState<Locale>(main);
  const [saved, flash] = useFlash();
  const save = useMutation({
    mutationFn: (v: { locale: Locale; text: RuleText }) => api.saveRuleText(rule.id, v.locale, v.text),
    onSuccess: async () => { await qc.invalidateQueries({ queryKey: QUERY_KEY }); flash(); },
  });
  const change = useMutation({
    mutationFn: (action: { move: 'up' | 'down' } | { status: Rule['status'] }) =>
      'move' in action ? api.moveRule(rule.id, action.move) : api.setRuleStatus(rule.id, action.status),
    onSuccess: () => qc.invalidateQueries({ queryKey: QUERY_KEY }),
  });
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    save.mutate({ locale, text: { title: String(f.get('title') ?? ''), body: String(f.get('body') ?? '') } });
  }
  return (
    <AdminDisclosure title={rule.title} titleId={titleId} description={t(RULE_LABEL[rule.kind], { n: number })}>
      <form onSubmit={submit} aria-labelledby={titleId} className="space-y-3">
        <div className="flex items-center gap-2">
          <button type="button" aria-label={t('admin.rules.moveUp')} disabled={isFirst || change.isPending} onClick={() => { change.mutate({ move: 'up' }); }} className={ICON_BUTTON}>
            <span aria-hidden="true">↑</span>
          </button>
          <button type="button" aria-label={t('admin.rules.moveDown')} disabled={isLast || change.isPending} onClick={() => { change.mutate({ move: 'down' }); }} className={ICON_BUTTON}>
            <span aria-hidden="true">↓</span>
          </button>
        </div>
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
        {change.isError ? <p role="alert" className="text-base text-red-700">{errorText(change.error, t)}</p> : null}
        {saved ? <p role="status" className="text-base">{t('admin.saved')}</p> : null}
        <div className="flex flex-col gap-2 sm:flex-row">
          <Button type="submit" disabled={save.isPending} className="w-full sm:w-auto">
            {save.isPending ? t('admin.saving') : t('admin.save')}
          </Button>
          <Button type="button" variant="secondary" disabled={change.isPending} onClick={() => { change.mutate({ status: 'archived' }); }} className="w-full sm:w-auto">
            {t('admin.rules.archive')}
          </Button>
        </div>
      </form>
    </AdminDisclosure>
  );
}

function AddRuleForm({ kind }: { kind: RuleKind }) {
  const t = useAporiaT();
  const qc = useQueryClient();
  const titleId = useId();
  const title = t(kind === 'principle' ? 'admin.rules.addPrinciple' : 'admin.rules.addManifest');
  const [fresh, setFresh] = useState(0);
  const [added, flash] = useFlash();
  const create = useMutation({
    mutationFn: (text: RuleText) => api.createRule({ kind, ...text }),
    onSuccess: async () => { await qc.invalidateQueries({ queryKey: QUERY_KEY }); setFresh((n) => n + 1); flash(); },
  });
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    create.mutate({ title: String(f.get('title') ?? ''), body: String(f.get('body') ?? '') });
  }
  return (
    <AdminDisclosure title={title} titleId={titleId}>
      <form key={fresh} onSubmit={submit} aria-labelledby={titleId} className="space-y-3">
        <FieldWithSource label={t('admin.rules.title')}>
          <input name="title" required maxLength={80} className={FIELD_CLASS} />
        </FieldWithSource>
        <FieldWithSource label={t('admin.rules.body')}>
          <textarea name="body" required maxLength={1500} rows={4} className={FIELD_CLASS} />
        </FieldWithSource>
        {create.isError ? <p role="alert" className="text-base text-red-700">{errorText(create.error, t)}</p> : null}
        {added ? <p role="status" className="text-base">{t('admin.rules.added')}</p> : null}
        <Button type="submit" disabled={create.isPending} className="w-full sm:w-auto">{t('admin.rules.add')}</Button>
      </form>
    </AdminDisclosure>
  );
}

function ArchivedRules({ rules }: { rules: Rule[] }) {
  const t = useAporiaT();
  const qc = useQueryClient();
  const restore = useMutation({
    mutationFn: (id: string) => api.setRuleStatus(id, 'active'),
    onSuccess: () => qc.invalidateQueries({ queryKey: QUERY_KEY }),
  });
  return (
    <AdminDisclosure title={t('admin.rules.archived', { n: rules.length })}>
      <ul className="space-y-2">
        {rules.map((r) => (
          <li key={r.id} className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <span className="flex-1 text-base">{r.title}</span>
            <Button type="button" variant="secondary" disabled={restore.isPending} onClick={() => { restore.mutate(r.id); }} className="w-full sm:w-auto">
              {t('admin.rules.restore')}
            </Button>
          </li>
        ))}
      </ul>
      {restore.isError ? <p role="alert" className="text-base text-red-700">{errorText(restore.error, t)}</p> : null}
    </AdminDisclosure>
  );
}

function RuleGroup({ kind, rules, main }: { kind: RuleKind; rules: Rule[]; main: Locale }) {
  const t = useAporiaT();
  const headingId = useId();
  const active = rules.filter((r) => r.status === 'active');
  const archived = rules.filter((r) => r.status === 'archived');
  return (
    <section aria-labelledby={headingId} className="space-y-4">
      <h2 id={headingId} className="text-lg font-medium">{t(GROUP_TITLE[kind], { n: active.length })}</h2>
      {active.length > 0 ? (
        <ul className="space-y-2">
          {active.map((r, i) => (
            <li key={r.id}>
              <RuleForm rule={r} number={i + 1} isFirst={i === 0} isLast={i === active.length - 1} main={main} />
            </li>
          ))}
        </ul>
      ) : null}
      <AddRuleForm kind={kind} />
      {archived.length > 0 ? <ArchivedRules rules={archived} /> : null}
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
      <section aria-labelledby={lockedId}>
        <AdminDisclosure title={t('admin.rules.safeguardsTitle')} titleId={lockedId}>
          <ol className="list-decimal space-y-2 pl-5 text-base">
            {safeguards.map((s) => <li key={s}>{s}</li>)}
          </ol>
          <p className="text-sm text-stone-600">{t('admin.rules.safeguardsNote')}</p>
        </AdminDisclosure>
      </section>
      <RuleGroup kind="principle" rules={rules.filter((r) => r.kind === 'principle')} main={mainLanguage} />
      <RuleGroup kind="manifest" rules={rules.filter((r) => r.kind === 'manifest')} main={mainLanguage} />
    </div>
  );
}
