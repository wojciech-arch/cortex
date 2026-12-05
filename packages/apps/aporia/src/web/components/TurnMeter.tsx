import { useAporiaT } from '../t';

export function TurnMeter({ used, total }: { used: number; total: number }) {
  const t = useAporiaT();
  return (
    <p className="text-base text-stone-600" aria-live="polite">
      {used < total ? t('dialog.turnsUsed', { used, total }) : t('errors.turnLimit')}
    </p>
  );
}
