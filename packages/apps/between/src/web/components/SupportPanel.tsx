import { CrisisScreen } from '@cortex/platform-ui';
import { useBetweenT } from '../t';
import { CloseControl } from './CloseControl';

/** Rendered only for the person who disclosed; the other side never gets this component, let alone its text. */
export function SupportPanel({ discussionId, canClose }: { discussionId: string; canClose: boolean }) {
  const t = useBetweenT();
  return (
    <section className="space-y-4">
      {canClose ? (
        <>
          <h2 className="text-2xl font-medium">{t('support.title')}</h2>
          <p>{t('support.body')}</p>
        </>
      ) : null}
      <CrisisScreen />
      <p className="font-medium">{t('support.violenceLine')}</p>
      {canClose ? <CloseControl discussionId={discussionId} label={t('support.close')} /> : null}
    </section>
  );
}
