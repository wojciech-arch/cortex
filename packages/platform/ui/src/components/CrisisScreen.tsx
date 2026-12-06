import { useCommonT } from '@cortex/platform-i18n';

export function CrisisScreen() {
  const t = useCommonT();
  return (
    <section role="alert" className="rounded-lg border border-[var(--ui-card-line,#d6d3d1)] bg-[var(--ui-card-bg,#ffffff)] p-6 text-[color:var(--ui-card-ink,inherit)]">
      <h2 className="mb-3 font-[family-name:var(--ui-font-heading,ui-serif,Georgia,Cambria,'Times_New_Roman',Times,serif)] text-2xl">{t('crisis.title')}</h2>
      <p className="mb-4">{t('crisis.body')}</p>
      <ul className="space-y-1 font-medium">
        <li>{t('crisis.pl116')}</li>
        <li>{t('crisis.pl800')}</li>
        <li>{t('crisis.emergency')}</li>
      </ul>
      <p className="mt-4 text-sm text-[color:var(--ui-card-muted,#57534e)]">{t('crisis.abroad')}</p>
    </section>
  );
}
