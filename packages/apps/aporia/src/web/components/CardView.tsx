import type { CardView as Card } from '../api';
import { useAporiaT } from '../t';

export function CardView({ card }: { card: Card }) {
  const t = useAporiaT();
  const roman = card.number !== null ? `${['0','I','II','III','IV','V','VI','VII','VIII','IX','X','XI','XII','XIII','XIV','XV','XVI','XVII','XVIII','XIX','XX','XXI','XXII'][card.number]}. ` : '';
  const sections = ([
    [t('card.essence'), card.essence], [t('card.potential'), card.potential], [t('card.shadow'), card.shadow],
    [t('card.question'), card.question], [t('card.move'), card.move],
  ] as const).filter((s): s is readonly [string, string] => s[1] !== null);
  return (
    <article className="rounded-xl border-2 border-stone-800 bg-stone-50 p-6 font-serif shadow-sm">
      <p className="text-xs uppercase tracking-[0.25em] text-stone-500">{t(`admin.groups.${card.group}`)} · {card.subtitle}</p>
      <h2 className="mb-4 mt-1 text-3xl uppercase tracking-widest">{roman}{card.name}</h2>
      <dl className="space-y-3">
        {sections.map(([label, value]) => (
          <div key={label}>
            <dt className="text-xs font-sans font-semibold uppercase tracking-wider text-stone-500">{label}</dt>
            <dd className="mt-0.5">{value}</dd>
          </div>
        ))}
      </dl>
    </article>
  );
}
