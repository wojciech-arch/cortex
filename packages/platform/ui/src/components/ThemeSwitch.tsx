import { useCommonT } from '@cortex/platform-i18n';
import { useThemePreference, type ThemeChoice } from '../theme';

const CHOICES: readonly ThemeChoice[] = ['auto', 'light', 'dark'];

export function ThemeSwitch() {
  const t = useCommonT();
  const { choice, setChoice } = useThemePreference();
  return (
    <div role="group" aria-label={t('theme.label')} className="flex gap-1">
      {CHOICES.map((c) => (
        <button key={c} type="button" aria-pressed={c === choice} onClick={() => setChoice(c)}
          className="min-h-11 min-w-11 rounded px-3 text-base ring-1 ring-[var(--chrome-line,#e7e5e4)] aria-pressed:bg-[var(--chrome-pressed-bg,#1c1917)] aria-pressed:text-[var(--chrome-pressed-ink,#fafaf9)] focus-visible:outline focus-visible:outline-2">
          {t(`theme.${c}`)}
        </button>
      ))}
    </div>
  );
}
