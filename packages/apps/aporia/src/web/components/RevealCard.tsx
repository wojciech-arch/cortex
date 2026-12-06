import { useEffect, useRef } from 'react';
import type { CardView as Card } from '../api';
import { useAporiaT } from '../t';
import { CardView } from './CardView';

interface RevealCardProps {
  card: Card;
  revealed: boolean;
  onReveal?: () => void;
  compact?: boolean;
  /** Id of the element naming the spread position, so each of several "reveal" buttons is distinguishable. */
  describedBy?: string;
}

export function RevealCard({ card, revealed, onReveal, compact = false, describedBy }: RevealCardProps) {
  const t = useAporiaT();
  const shown = useRef<HTMLDivElement>(null);
  const wasRevealed = useRef(revealed);
  useEffect(() => {
    if (revealed && !wasRevealed.current) shown.current?.focus();
    wasRevealed.current = revealed;
  }, [revealed]);
  if (!revealed) {
    const back = `mx-auto flex aspect-[2/3] w-full items-center justify-center rounded-xl border-2 border-ap-line bg-ap-card text-ap-ink tracking-widest ${compact ? 'max-w-36 md:max-w-xs' : 'max-w-xs'}`;
    if (!onReveal) return <p className={back}>{t('session.unrevealed')}</p>;
    return (
      <button type="button" onClick={onReveal} aria-describedby={describedBy}
        className={`${back} hover:border-ap-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4`}>
        {t('card.reveal')}
      </button>
    );
  }
  return <div ref={shown} tabIndex={-1} className="animate-[aporia-flip_0.6s_ease-out] outline-none motion-reduce:animate-none"><CardView card={card} /></div>;
}
