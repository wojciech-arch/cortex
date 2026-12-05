import { useEffect, useRef } from 'react';
import type { CardView as Card } from '../api';
import { useAporiaT } from '../t';
import { CardView } from './CardView';

interface RevealCardProps {
  card: Card;
  revealed: boolean;
  onReveal: () => void;
  /** Id of the element naming the spread position, so each of several "reveal" buttons is distinguishable. */
  describedBy?: string;
}

export function RevealCard({ card, revealed, onReveal, describedBy }: RevealCardProps) {
  const t = useAporiaT();
  const shown = useRef<HTMLDivElement>(null);
  const wasRevealed = useRef(revealed);
  useEffect(() => {
    if (revealed && !wasRevealed.current) shown.current?.focus();
    wasRevealed.current = revealed;
  }, [revealed]);
  if (!revealed) {
    return (
      <button type="button" onClick={onReveal} aria-describedby={describedBy}
        className="mx-auto flex aspect-[2/3] w-full max-w-xs items-center justify-center rounded-xl border-2 border-stone-800 bg-stone-900 text-stone-100 font-serif tracking-widest hover:bg-stone-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4">
        {t('card.reveal')}
      </button>
    );
  }
  return <div ref={shown} tabIndex={-1} className="animate-[aporia-flip_0.6s_ease-out] outline-none motion-reduce:animate-none"><CardView card={card} /></div>;
}
