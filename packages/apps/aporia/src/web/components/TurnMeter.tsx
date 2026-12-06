import { useAporiaT } from '../t';

export function TurnMeter({ used, total }: { used: number; total: number }) {
  const t = useAporiaT();
  return (
    <p className="text-base text-ap-muted" aria-live="polite">
      {used < total ? t('dialog.turnsUsed', { used, total }) : t('errors.turnLimit')}
    </p>
  );
}
