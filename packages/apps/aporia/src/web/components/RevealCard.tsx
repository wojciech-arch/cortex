import type { CardView as Card } from '../api';
import { useAporiaT } from '../t';
import { CardView } from './CardView';

export function RevealCard({ card, revealed, onReveal }: { card: Card; revealed: boolean; onReveal: () => void }) {
  const t = useAporiaT();
  if (!revealed) {
    return (
      <button type="button" onClick={onReveal}
        className="flex aspect-[2/3] w-full max-w-xs items-center justify-center rounded-xl border-2 border-stone-800 bg-stone-900 text-stone-100 font-serif tracking-widest hover:bg-stone-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4">
        {t('card.reveal')}
      </button>
    );
  }
  return <div className="animate-[aporia-flip_0.6s_ease-out] motion-reduce:animate-none" aria-live="polite"><CardView card={card} /></div>;
}
