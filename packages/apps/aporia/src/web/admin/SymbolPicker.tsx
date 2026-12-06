import { useId } from 'react';
import type { CardSymbol } from '../api';
import { useAporiaT } from '../t';

interface Props {
  symbols: readonly CardSymbol[];
  value: string | null;
  onChange: (id: string | null) => void;
}

const BUTTON = 'flex items-center justify-center rounded border text-base focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2';
const state = (pressed: boolean) => (pressed ? 'border-stone-900 ring-2 ring-stone-900' : 'border-stone-300');

/** Axiom symbols are drawn in ivory for the accent card face, so on white they vanish; show them on that face. */
export function symbolBackground(id: string, pressed = false): string {
  if (id.startsWith('axiom-')) return 'bg-[#9e4c3b]';
  return pressed ? 'bg-stone-200' : 'bg-white';
}

export function SymbolPicker({ symbols, value, onChange }: Props) {
  const t = useAporiaT();
  const labelId = useId();
  return (
    <div role="group" aria-labelledby={labelId} className="space-y-1">
      <span id={labelId} className="block text-base">{t('admin.card.symbol')}</span>
      <div className="flex flex-wrap gap-3">
        <button type="button" aria-pressed={value === null} onClick={() => { onChange(null); }} className={`${BUTTON} min-h-11 px-3 ${state(value === null)} ${value === null ? 'bg-stone-200' : 'bg-white'}`}>
          {t('admin.card.noSymbol')}
        </button>
        {symbols.map((s) => (
          <button key={s.id} type="button" aria-label={t('admin.card.symbolN', { id: s.id })} aria-pressed={value === s.id} onClick={() => { onChange(s.id); }} className={`${BUTTON} h-11 w-11 ${state(value === s.id)} ${symbolBackground(s.id, value === s.id)}`}>
            <img src={s.path} alt="" className="h-9 w-9" />
          </button>
        ))}
      </div>
    </div>
  );
}
