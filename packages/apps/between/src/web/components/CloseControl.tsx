import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Button } from '@cortex/platform-ui';
import { api, discussionKey, discussionsKey } from '../api';
import { useBetweenT } from '../t';
import { errorText } from '../useLocale';

export function CloseControl({ discussionId, label }: { discussionId: string; label: string }) {
  const t = useBetweenT();
  const qc = useQueryClient();
  const [asking, setAsking] = useState(false);
  const close = useMutation({
    mutationFn: () => api.close(discussionId),
    onSuccess: async () => {
      await Promise.all([qc.invalidateQueries({ queryKey: discussionKey(discussionId) }), qc.invalidateQueries({ queryKey: discussionsKey })]);
    },
  });
  if (!asking) return <Button variant="secondary" onClick={() => setAsking(true)}>{label}</Button>;
  return (
    <div className="space-y-3 rounded-lg border border-stone-300 p-4">
      <p>{t('talk.closeConfirm')}</p>
      {close.isError ? <p role="alert" className="text-[color:var(--between-alert)]">{errorText(close.error, t)}</p> : null}
      <div className="flex flex-wrap gap-2">
        <Button variant="danger" disabled={close.isPending} onClick={() => close.mutate()}>{t('talk.closeYes')}</Button>
        <Button variant="secondary" onClick={() => setAsking(false)}>{t('talk.cancel')}</Button>
      </div>
    </div>
  );
}
