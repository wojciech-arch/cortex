import { PublicManifest } from '../components/Manifest';
import { useAporiaT } from '../t';

export function WelcomeNotice() {
  const t = useAporiaT();
  return (
    <div className="space-y-2 rounded-lg border border-stone-300 bg-white p-4 text-base">
      <p>{t('welcome.what')}</p>
      <p>{t('welcome.ai')}</p>
      <p>{t('welcome.data')}</p>
      <PublicManifest />
    </div>
  );
}
