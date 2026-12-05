import { useCommonT } from '@cortex/platform-i18n';

export function CrisisScreen() {
  const t = useCommonT();
  return (
    <section role="alert" className="rounded-lg border border-stone-300 bg-white p-6">
      <h2 className="mb-3 font-serif text-2xl">{t('crisis.title')}</h2>
      <p className="mb-4">{t('crisis.body')}</p>
      <ul className="space-y-1 font-medium">
        <li>{t('crisis.pl116')}</li>
        <li>{t('crisis.pl800')}</li>
        <li>{t('crisis.emergency')}</li>
      </ul>
      <p className="mt-4 text-sm text-stone-600">{t('crisis.abroad')}</p>
    </section>
  );
}
