import { useId } from 'react';
import type { DialogMessage, DialogMode, Message, SessionDetail } from '../api';
import { useAporiaT } from '../t';
import { AiText } from './AiText';

/** Consecutive messages in the same mode form one group: the server stores no switch markers, only each turn's mode. */
function byMode(dialog: readonly DialogMessage[]): { mode: DialogMode; messages: DialogMessage[] }[] {
  const groups: { mode: DialogMode; messages: DialogMessage[] }[] = [];
  for (const m of dialog) {
    const last = groups.at(-1);
    if (last && last.mode === m.mode) last.messages.push(m);
    else groups.push({ mode: m.mode, messages: [m] });
  }
  return groups;
}

export function DialogRecord({ session, className }: { session: SessionDetail; className: string }) {
  const t = useAporiaT();
  const titleId = useId();
  if (session.dialog.length === 0) return null;
  return (
    <section aria-labelledby={titleId} className={`space-y-6 ${className}`}>
      <h2 id={titleId} className="text-2xl font-medium tracking-wide">{t('dialog.title')}</h2>
      {byMode(session.dialog).map((g, i) => (
        <div key={i} className="space-y-3">
          <h3 className="text-sm font-medium uppercase tracking-[0.2em] text-ap-muted">{t(`dialog.mode.${g.mode}.label`)}</h3>
          <Thread messages={g.messages} />
        </div>
      ))}
    </section>
  );
}

export function Thread({ messages }: { messages: readonly Pick<Message, 'role' | 'body'>[] }) {
  const t = useAporiaT();
  return (
    <ol className="space-y-3">
      {messages.map((m, i) => (
        <li key={i} className={m.role === 'ai' ? 'text-base' : 'whitespace-pre-wrap border-l-2 border-ap-line pl-3 text-base text-ap-muted'}>
          <span className="sr-only">{m.role === 'ai' ? t('dialog.guide') : t('dialog.you')}: </span>
          {m.role === 'ai' ? <AiText text={m.body} /> : m.body}
        </li>
      ))}
    </ol>
  );
}
