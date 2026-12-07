import type { SideStatus } from '../api';
import { useBetweenT } from '../t';

export function StatusLine({ status }: { status: SideStatus }) {
  const t = useBetweenT();
  return <p className="text-base text-stone-600">{t('reveal.them')}: <span className="font-medium">{t(`status.${status}`)}</span></p>;
}
