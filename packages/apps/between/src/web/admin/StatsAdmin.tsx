import { useQuery } from '@tanstack/react-query';
import { api } from '../api';
import { useBetweenT } from '../t';
import { errorText } from '../useLocale';

export function StatsAdmin() {
  const t = useBetweenT();
  const q = useQuery({ queryKey: ['between', 'admin', 'stats'], queryFn: api.stats });
  if (q.isError) return <p role="alert" className="text-red-700">{errorText(q.error, t)}</p>;
  if (!q.data) return null;
  const d = q.data;
  const rows: [string, number][] = [
    [`${t('stats.discussions')}: ${t('stats.waiting')}`, d.discussions.waiting],
    [`${t('stats.discussions')}: ${t('stats.active')}`, d.discussions.active],
    [`${t('stats.discussions')}: ${t('stats.closed')}`, d.discussions.closed],
    [`${t('stats.rounds')}: ${t('stats.active')}`, d.rounds.active],
    [`${t('stats.rounds')}: ${t('stats.revealing')}`, d.rounds.revealing],
    [`${t('stats.rounds')}: ${t('stats.revealed')}`, d.rounds.revealed],
    [`${t('stats.rounds')}: ${t('stats.blocked')}`, d.rounds.blocked],
    [t('stats.storyFailures'), d.storyFailures],
    [t('stats.aiTurnsToday'), d.aiTurnsToday],
  ];
  return (
    <table className="text-sm text-stone-900">
      <caption className="mb-2 text-left font-medium">{t('stats.title')}</caption>
      <tbody>{rows.map(([label, n]) => <tr key={label} className="border-b border-stone-200"><th scope="row" className="py-1 pr-6 text-left font-normal">{label}</th><td className="py-1 text-right">{n}</td></tr>)}</tbody>
    </table>
  );
}
