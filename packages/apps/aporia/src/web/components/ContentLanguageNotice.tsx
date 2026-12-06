import type { Locale } from '@cortex/platform-core';
import { useAporiaT } from '../t';

/** Shown when the server reports that some published content is missing in the UI language and falls back to the main one. */
export function ContentLanguageNotice({ language, fallback }: { language: Locale; fallback: boolean }) {
  const t = useAporiaT();
  if (!fallback) return null;
  return <p className="mb-6 rounded-md border border-ap-line p-3 text-base">{t('home.languageNotice', { language: t(`languages.${language}`) })}</p>;
}
