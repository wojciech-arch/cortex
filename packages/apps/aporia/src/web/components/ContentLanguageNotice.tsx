import { useAporiaT } from '../t';
import { useLocale } from '../useLocale';

/** The deck exists in Polish only, so any other UI language gets Polish cards; say so up front. */
export function ContentLanguageNotice() {
  const t = useAporiaT();
  const locale = useLocale();
  if (locale === 'pl') return null;
  return <p className="mb-6 rounded-md border border-stone-300 p-3 text-base">{t('home.languageNotice')}</p>;
}
