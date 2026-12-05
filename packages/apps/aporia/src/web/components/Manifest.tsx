import { useId } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api, type ManifestRow } from '../api';
import { useAporiaT } from '../t';

export function Manifest({ rows }: { rows: readonly ManifestRow[] }) {
  const t = useAporiaT();
  const titleId = useId();
  if (rows.length === 0) return null;
  return (
    <section aria-labelledby={titleId} className="mt-10 border-t border-stone-300 pt-6">
      <h2 id={titleId} className="text-sm font-medium uppercase tracking-[0.2em]">{t('manifest.title')}</h2>
      <ol className="mt-4 space-y-5">
        {rows.map((m, i) => (
          <li key={i}>
            <h3 className="text-base font-medium">{m.title}</h3>
            <p className="mt-1 text-base leading-relaxed">{m.body}</p>
          </li>
        ))}
      </ol>
    </section>
  );
}

/** For signed-out visitors, who cannot read GET /home: the manifest is decoration there, so a failed load shows nothing. */
export function PublicManifest() {
  const q = useQuery({ queryKey: ['aporia', 'manifest'], queryFn: api.manifest, retry: false });
  return q.data ? <Manifest rows={q.data.manifest} /> : null;
}
