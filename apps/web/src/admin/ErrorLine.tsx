import { useCommonT } from '@cortex/platform-i18n';
import { errorText, isAbort } from '../errorText';

export function ErrorLine({ error }: { error: unknown }) {
  const t = useCommonT();
  if (!error || isAbort(error)) return null;
  return <p role="alert" className="text-red-700">{errorText(t, error)}</p>;
}
