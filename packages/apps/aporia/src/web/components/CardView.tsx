import type { CardView as Card } from '../api';
import { useAporiaT } from '../t';

type T = ReturnType<typeof useAporiaT>;
type Section = readonly [label: string, value: string | null];

const ROMAN_STEPS: readonly (readonly [number, string])[] = [[90, 'XC'], [50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']];

/** Roman numerals for the arcana numbers an admin may use (1 to 99); 0 stays "0". */
export function romanNumeral(n: number): string {
  if (n === 0) return '0';
  let rest = n;
  let out = '';
  for (const [value, glyph] of ROMAN_STEPS) {
    while (rest >= value) { out += glyph; rest -= value; }
  }
  return out;
}

function filled(sections: readonly Section[]): [string, string][] {
  return sections.flatMap(([label, value]) => (value ? [[label, value] as [string, string]] : []));
}

/** Which face palette a card wears; the compact board face and the full card must agree. */
export function faceVariant(card: Card): 'arcana' | 'axiom' {
  return card.group === 'axiom' ? 'axiom' : 'arcana';
}

/** Arcana and axioms wear the atlas face with or without a symbol; only the retired pre-atlas groups use the legacy face. */
function hasAtlasFace(card: Card): boolean {
  return card.group === 'arcana' || card.group === 'axiom';
}

export function CardView({ card }: { card: Card }) {
  const t = useAporiaT();
  return hasAtlasFace(card) ? <AtlasCard card={card} t={t} /> : <LegacyCard card={card} t={t} />;
}

function AtlasCard({ card, t }: { card: Card; t: T }) {
  const axiom = card.group === 'axiom';
  const sections = filled(axiom
    ? [[t('card.essence'), card.essence], [t('card.intervention'), card.question]]
    : [[t('card.essence'), card.essence], [t('card.potential'), card.potential], [t('card.shadow'), card.shadow],
      [t('card.question'), card.question], [t('card.move'), card.move]]);
  return (
    <article data-variant={faceVariant(card)} className="aporia-card aporia-face w-full rounded-xl px-5 py-6 shadow-sm sm:px-8">
      <header className="flex flex-col items-center text-center">
        <p aria-hidden="true" className="text-xs font-medium tracking-[0.3em]">{t('card.signature')}</p>
        {!axiom && card.number !== null ? <p className="mt-3 text-base tracking-[0.2em]">{romanNumeral(card.number)}</p> : null}
        {card.imagePath ? <img src={card.imagePath} alt="" className="my-6 aspect-square w-40 max-w-full sm:w-48" /> : <div className="my-3" />}
        <h2 className="text-2xl font-medium uppercase tracking-wide">{card.name}</h2>
        <p className="mt-1 text-base">{card.subtitle}</p>
      </header>
      <dl className="aporia-card-rule mt-6 space-y-4 pt-6">
        {sections.map(([label, value]) => (
          <div key={label}>
            <dt className="aporia-card-label text-xs font-medium uppercase tracking-[0.2em]">{label}</dt>
            <dd className="mt-1 text-base leading-relaxed">{value}</dd>
          </div>
        ))}
      </dl>
    </article>
  );
}

function LegacyCard({ card, t }: { card: Card; t: T }) {
  const roman = card.number !== null ? `${romanNumeral(card.number)}. ` : '';
  const sections = filled([
    [t('card.essence'), card.essence], [t('card.potential'), card.potential], [t('card.shadow'), card.shadow],
    [t('card.question'), card.question], [t('card.move'), card.move],
  ]);
  return (
    <article data-variant="arcana" className="aporia-card aporia-face w-full rounded-xl p-6 shadow-sm">
      <p className="text-xs uppercase tracking-[0.25em] opacity-70">{t(`admin.groups.${card.group}`)} · {card.subtitle}</p>
      <h2 className="mb-4 mt-1 text-3xl uppercase tracking-widest">{roman}{card.name}</h2>
      <dl className="space-y-3">
        {sections.map(([label, value]) => (
          <div key={label}>
            <dt className="aporia-card-label text-xs font-semibold uppercase tracking-wider">{label}</dt>
            <dd className="mt-0.5 text-base">{value}</dd>
          </div>
        ))}
      </dl>
    </article>
  );
}
