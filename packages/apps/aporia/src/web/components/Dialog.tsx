import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Button } from '@cortex/platform-ui';
import type { Message } from '../api';
import { useAporiaT } from '../t';
import { AiText } from './AiText';

interface DialogProps {
  messages: Message[];
  disabled: boolean;
  pending: boolean;
  onSend: (text: string) => Promise<boolean>;
}

export function Dialog({ messages, disabled, pending, onSend }: DialogProps) {
  const t = useAporiaT();
  const [text, setText] = useState('');
  const box = useRef<HTMLTextAreaElement>(null);
  const wasPending = useRef(pending);
  useEffect(() => {
    if (wasPending.current && !pending && !disabled) box.current?.focus();
    wasPending.current = pending;
  }, [pending, disabled]);

  async function submit(e?: FormEvent) {
    e?.preventDefault();
    const body = text.trim();
    if (!body || disabled || pending) return;
    if (await onSend(body)) setText('');
  }
  return (
    <div className="space-y-4">
      <ol className="space-y-3" aria-live="polite">
        {messages.map((m, i) => (
          <li key={i} className={m.role === 'ai' ? 'font-serif' : 'border-l-2 border-stone-300 pl-3 text-stone-700'}>
            <span className="sr-only">{m.role === 'ai' ? t('dialog.guide') : t('dialog.you')}: </span>{m.role === 'ai' ? <AiText text={m.body} /> : m.body}
          </li>
        ))}
        {pending ? <li className="italic text-stone-500">{t('dialog.thinking')}</li> : null}
      </ol>
      <form onSubmit={(e) => void submit(e)} className="flex gap-2">
        <textarea ref={box} value={text} onChange={(e) => setText(e.target.value)} disabled={disabled} rows={2} maxLength={2000}
          placeholder={t('dialog.placeholder')} aria-label={t('dialog.placeholder')} className="flex-1 rounded border p-2"
          onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) void submit(); }} />
        <Button type="submit" disabled={disabled || pending || !text.trim()}>{t('dialog.send')}</Button>
      </form>
    </div>
  );
}
