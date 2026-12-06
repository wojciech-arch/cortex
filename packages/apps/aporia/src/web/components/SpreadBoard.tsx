import { Fragment, useId, useState, type ReactNode } from 'react';
import type { SessionCard, SpreadView } from '../api';
import { useAporiaT } from '../t';
import { errorText } from '../useLocale';
import { useReveals } from './CardDetail';
import { CardView, faceVariant, romanNumeral } from './CardView';
import { RevealCard } from './RevealCard';

type Position = SpreadView['positions'][number];
type Reveals = ReturnType<typeof useReveals>;

interface SpreadBoardProps {
  sessionId: string;
  cards: SessionCard[];
  positions: Position[];
  open: boolean;
  /** The revealed-card controls; the page owns them so unsaved insight drafts survive and finish() can save them. */
  renderDetail: (card: SessionCard) => ReactNode;
}

// Literal class names: Tailwind only generates classes it can read in the source.
const COLUMNS: Record<number, string> = {
  2: 'md:grid-cols-[repeat(min(2,5),minmax(0,1fr))]',
  3: 'md:grid-cols-[repeat(min(3,5),minmax(0,1fr))]',
  4: 'md:grid-cols-[repeat(min(4,5),minmax(0,1fr))]',
  5: 'md:grid-cols-[repeat(min(5,5),minmax(0,1fr))]',
  6: 'md:grid-cols-[repeat(min(6,5),minmax(0,1fr))]',
  7: 'md:grid-cols-[repeat(min(7,5),minmax(0,1fr))]',
  8: 'md:grid-cols-[repeat(min(8,5),minmax(0,1fr))]',
  9: 'md:grid-cols-[repeat(min(9,5),minmax(0,1fr))]',
  10: 'md:grid-cols-[repeat(min(10,5),minmax(0,1fr))]',
};

export function SpreadBoard({ sessionId, cards, positions, open, renderDetail }: SpreadBoardProps) {
  const t = useAporiaT();
  const reveals = useReveals(sessionId, open);
  const [chosen, setChosen] = useState<number | null>(null);
  const info = (card: SessionCard) => positions.find((p) => p.idx === card.positionIdx);
  const firstShown = cards.find((c) => reveals.isShown(c));
  const selected = cards.find((c) => c.positionIdx === chosen) ?? firstShown;
  const selectedNumber = selected ? cards.indexOf(selected) + 1 : 0;
  const selectedInfo = selected ? info(selected) : undefined;

  function onCell(card: SessionCard) {
    if (!reveals.isShown(card)) reveals.reveal(card);
    setChosen(card.positionIdx);
  }

  return (
    <>
      <ol className="mt-10 space-y-12 md:hidden">
        {cards.map((c, i) => (
          <PhoneItem key={c.positionIdx} card={c} number={i + 1} position={info(c)} reveals={reveals} open={open}>
            {renderDetail(c)}
          </PhoneItem>
        ))}
      </ol>

      <div role="group" aria-label={t('card.board')} className={`mt-10 hidden gap-4 md:grid ${COLUMNS[Math.min(Math.max(cards.length, 2), 10)]}`}>
        {cards.map((c, i) => (
          <GridCell key={c.positionIdx} card={c} number={i + 1} position={info(c)} shown={reveals.isShown(c)}
            selected={selected === c} onSelect={open || reveals.isShown(c) ? () => onCell(c) : undefined} />
        ))}
      </div>
      {cards.map((c, i) => {
        const error = reveals.errorFor(c);
        return error ? (
          <p key={c.positionIdx} role="alert" className="mt-3 hidden text-base text-ap-alert md:block">
            {t('card.position', { n: i + 1 })} · {info(c)?.label ?? ''}: {errorText(error, t)}
          </p>
        ) : null;
      })}
      <section aria-live="polite" className="mt-8 hidden max-w-2xl md:block">
        {selected && reveals.isShown(selected) ? (
          <div className="space-y-4">
            <p className="text-sm font-medium uppercase tracking-[0.2em] text-ap-muted">
              {t('card.position', { n: selectedNumber })} · {selectedInfo?.label ?? ''}
            </p>
            <p className="text-base">{selectedInfo?.meaning ?? ''}</p>
            <CardView card={selected.card} />
            <Fragment key={selected.positionIdx}>{renderDetail(selected)}</Fragment>
          </div>
        ) : null}
      </section>
    </>
  );
}

interface CellProps { card: SessionCard; number: number; position: Position | undefined }

function PhoneItem({ card, number, position, reveals, open, children }: CellProps & { reveals: Reveals; open: boolean; children: ReactNode }) {
  const t = useAporiaT();
  const headingId = useId();
  const shown = reveals.isShown(card);
  const error = reveals.errorFor(card);
  return (
    <li aria-labelledby={headingId}>
      <h2 id={headingId} className="text-sm font-medium uppercase tracking-[0.2em] text-ap-muted">
        {t('card.position', { n: number })} · {position?.label ?? ''}
      </h2>
      <p className="mb-4 mt-1 text-base">{position?.meaning ?? ''}</p>
      <RevealCard card={card.card} revealed={shown} onReveal={open ? () => reveals.reveal(card) : undefined} compact describedBy={headingId} />
      {error ? <p role="alert" className="mt-3 text-base text-ap-alert">{errorText(error, t)}</p> : null}
      {shown ? <div className="mt-4">{children}</div> : null}
    </li>
  );
}

function GridCell({ card, number, position, shown, selected, onSelect }: CellProps & { shown: boolean; selected: boolean; onSelect?: () => void }) {
  const t = useAporiaT();
  const labelId = useId();
  const face = 'flex aspect-[2/3] min-h-11 w-full flex-col items-center justify-center gap-2 rounded-xl border-2 px-2 text-center text-ap-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4';
  return (
    <div className="min-w-0">
      <p id={labelId} className="mb-2 text-sm font-medium uppercase tracking-[0.2em] text-ap-muted">
        {t('card.position', { n: number })} · {position?.label ?? ''}
      </p>
      {onSelect ? <button type="button" aria-pressed={selected} aria-describedby={labelId} onClick={onSelect} data-variant={shown ? faceVariant(card.card) : undefined}
        className={`${face} ${selected ? 'border-ap-accent ring-2 ring-ap-accent ring-offset-2 ring-offset-ap-bg' : 'border-ap-line hover:border-ap-accent'} ${shown ? 'aporia-face' : 'bg-ap-card'}`}>
        {shown ? (
          <>
            <span aria-hidden="true" className="text-xs font-medium tracking-[0.3em]">{t('card.signature')}</span>
            {card.card.group === 'arcana' && card.card.number !== null ? <span className="text-sm">{romanNumeral(card.card.number)}</span> : null}
            {card.card.imagePath ? <img src={card.card.imagePath} alt="" className="aspect-square w-16 max-w-full" /> : null}
            <span className="max-w-full break-words text-base font-medium uppercase tracking-wide">{card.card.name}</span>
          </>
        ) : <span className="tracking-widest">{t('card.reveal')}</span>}
      </button> : <p className={`${face} border-ap-line bg-ap-card`}>{t('session.unrevealed')}</p>}
    </div>
  );
}
