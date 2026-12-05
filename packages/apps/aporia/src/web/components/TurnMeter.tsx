import { useAporiaT } from '../t';

export function TurnMeter({ used, total }: { used: number; total: number }) {
  const t = useAporiaT();
  const left = Math.max(0, total - used);
  return <p className="text-sm text-stone-600" aria-live="polite">{left > 0 ? t('dialog.turnsLeft', { n: left, total }) : t('dialog.capReached')}</p>;
}
