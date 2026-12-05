import { useQuery } from '@tanstack/react-query';
import { api } from '../api';
import { useAporiaT } from '../t';
import { errorText } from '../useLocale';

export function StatsAdmin() {
  const t = useAporiaT();
  const q = useQuery({ queryKey: ['aporia', 'admin', 'stats'], queryFn: api.stats });
  if (q.isError) return <p role="alert" className="text-red-700">{errorText(q.error, t)}</p>;
  if (!q.data) return null;
  const d = q.data;
  return (
    <section className="space-y-4 text-sm">
      <dl className="grid max-w-md grid-cols-2 gap-2">
        <dt>{t('admin.completion')}</dt><dd>{Math.round(d.completionRate * 100)}%</dd>
        <dt>{t('admin.checkinsDue')}</dt><dd>{d.checkinsDue}</dd>
        <dt>{t('admin.checkinsAnswered')}</dt><dd>{d.checkinsAnswered}</dd>
      </dl>
      <table>
        <caption className="text-left font-medium">{t('admin.sessionsByDay')}</caption>
        <tbody>{d.sessionsByDay.map((r) => <tr key={r.day}><td className="pr-4">{r.day}</td><td>{r.count}</td></tr>)}</tbody>
      </table>
    </section>
  );
}
