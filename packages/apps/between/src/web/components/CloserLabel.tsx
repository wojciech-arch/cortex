import { useBetweenT } from '../t';

export function CloserLabel({ show }: { show: boolean }) {
  const t = useBetweenT();
  return show ? <span className="mb-1 block text-sm text-[color:var(--between-muted)]">{t('closer.label')}</span> : null;
}
