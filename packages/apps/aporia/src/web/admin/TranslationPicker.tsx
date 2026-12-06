import { useId } from 'react';
import type { Locale } from '@cortex/platform-core';
import type { TranslationState } from '../api';
import { useAporiaT } from '../t';
import { FIELD_CLASS } from './FieldWithSource';

interface Props {
  value: Locale;
  locales: readonly Locale[];
  main: Locale;
  states: Record<Locale, TranslationState>;
  onChange: (locale: Locale) => void;
}

export function TranslationPicker({ value, locales, main, states, onChange }: Props) {
  const t = useAporiaT();
  const id = useId();
  const options = [main, ...locales.filter((l) => l !== main)];
  return (
    <div>
      <label htmlFor={id} className="block text-base font-medium">{t('admin.translation')}</label>
      <select id={id} value={value} onChange={(e) => { const next = options.find((l) => l === e.target.value); if (next) onChange(next); }} className={FIELD_CLASS}>
        {options.map((l) => (
          <option key={l} value={l}>
            {l === main ? `${t(`languages.${l}`)} ${t('admin.mainTag')}` : `${t(`languages.${l}`)} — ${t(`admin.translationState.${states[l]}`)}`}
          </option>
        ))}
      </select>
    </div>
  );
}
