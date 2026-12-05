import { useState } from 'react';
import { useCommonT } from '@cortex/platform-i18n';
import { errorText, isAbort } from '../errorText';

export function ErrorLine({ error }: { error: unknown }) {
  const t = useCommonT();
  if (!error || isAbort(error)) return null;
  return <p role="alert" className="text-red-700">{errorText(t, error)}</p>;
}

/** One error slot for a panel: a new action clears the previous failure so stale messages never linger. */
export function useActionError() {
  const [error, setError] = useState<unknown>(null);
  return { error, options: { onMutate: () => setError(null), onError: (e: unknown) => setError(e) } };
}
