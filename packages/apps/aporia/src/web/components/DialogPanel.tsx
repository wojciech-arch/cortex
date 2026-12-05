import { Fragment, useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ApiError, Button } from '@cortex/platform-ui';
import { api, type DialogMode, type SessionDetail } from '../api';
import { useAporiaT } from '../t';
import { errorText } from '../useLocale';
import { AiText } from './AiText';
import { TurnMeter } from './TurnMeter';

const MODES: readonly DialogMode[] = ['self', 'spread', 'confront', 'situation'];

const ICON_PATHS: Record<DialogMode, ReactNode> = {
  self: <path d="M12 4c4.4 0 8 2.9 8 6.5S16.4 17 12 17c-1 0-2-.1-2.9-.4L5 18.5l1.2-3.4C4.8 13.9 4 12.3 4 10.5 4 6.9 7.6 4 12 4z" />,
  spread: (
    <>
      <circle cx="12" cy="5.5" r="2" /><circle cx="6" cy="18" r="2" /><circle cx="18" cy="18" r="2" />
      <path d="M12 7.5V12m0 0-4.6 4.4M12 12l4.6 4.4" />
    </>
  ),
  confront: (
    <>
      <path d="M4 8V5.5A1.5 1.5 0 0 1 5.5 4H8m8 0h2.5A1.5 1.5 0 0 1 20 5.5V8m0 8v2.5a1.5 1.5 0 0 1-1.5 1.5H16m-8 0H5.5A1.5 1.5 0 0 1 4 18.5V16" />
      <path d="M7 12s1.8-3 5-3 5 3 5 3-1.8 3-5 3-5-3-5-3z" /><circle cx="12" cy="12" r="1.3" />
    </>
  ),
  situation: (
    <>
      <path d="M3.5 4.5h10v7H8L4.5 14v-2.5h-1z" />
      <path d="M15.5 9h5v7h-1v2.5L16 16h-5.5v-2" />
    </>
  ),
};

function Vesica() {
  return (
    <svg aria-hidden="true" focusable="false" viewBox="0 0 64 40" className="h-10 w-16">
      <path d="M32 7.88A14 14 0 0 1 32 32.12 14 14 0 0 1 32 7.88z" fill="#9E4C3B" />
      <circle cx="25" cy="20" r="14" fill="none" stroke="var(--aporia-ivory)" strokeWidth="1" />
      <circle cx="39" cy="20" r="14" fill="none" stroke="var(--aporia-ivory)" strokeWidth="1" />
      <path d="M32 2v36" stroke="var(--aporia-ivory)" strokeWidth="0.6" strokeDasharray="1.5 1.5" opacity="0.6" />
      <circle cx="32" cy="20" r="1.6" fill="var(--aporia-ivory)" />
    </svg>
  );
}

function ModeIcon({ mode }: { mode: DialogMode }) {
  return (
    <svg aria-hidden="true" focusable="false" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" className="h-7 w-7 shrink-0">
      {ICON_PATHS[mode]}
    </svg>
  );
}

const chipClass = (active: boolean) =>
  `min-h-11 rounded-full border px-4 text-base disabled:cursor-default ${active
    ? 'border-[color:var(--aporia-accent)] bg-[color:var(--aporia-accent)] text-[color:var(--aporia-ivory)]'
    : 'border-stone-400 disabled:opacity-50'}`;

interface DialogPanelProps {
  session: SessionDetail;
  onCrisis: () => void;
}

/** The optional session dialog: nothing here calls the AI until the user picks a mode or sends a message. */
export function DialogPanel({ session, onCrisis }: DialogPanelProps) {
  const t = useAporiaT();
  const qc = useQueryClient();
  const titleId = useId();
  const bodyId = useId();
  const box = useRef<HTMLTextAreaElement>(null);
  const [expanded, setExpanded] = useState(session.dialog.length > 0);
  const [text, setText] = useState('');
  const focusBoxAfterRender = useRef(false);
  const turn = useMutation({
    mutationFn: (v: { mode: DialogMode; text?: string }) => api.dialog(session.id, v.mode, v.text),
    onSuccess: async (result, v) => {
      if (result.kind === 'crisis') {
        onCrisis();
        return;
      }
      if (v.text !== undefined) setText((current) => (current.trim() === v.text ? '' : current));
      await qc.invalidateQueries({ queryKey: ['aporia', 'session', session.id] });
      if (v.text !== undefined) box.current?.focus();
    },
  });

  // A mode choice unmounts the list row or disables the chip that holds focus; hand focus to the message box instead.
  useEffect(() => {
    if (focusBoxAfterRender.current && box.current) {
      focusBoxAfterRender.current = false;
      box.current.focus();
    }
  });

  const modes = MODES.filter((m) => m !== 'spread' || session.spread.cardCount >= 2);
  const thread = session.dialog;
  const pending = turn.isPending;
  const activeMode = pending ? turn.variables?.mode : thread.at(-1)?.mode;
  const capped = session.dialogTurnsUsed >= session.dialogTurns || (turn.error instanceof ApiError && turn.error.code === 'turn-limit');
  const locked = session.status !== 'open' || capped;
  const started = thread.length > 0 || pending;
  const label = (m: DialogMode) => t(`dialog.mode.${m}.label`);

  function choose(mode: DialogMode) {
    if (locked || pending || mode === thread.at(-1)?.mode) return;
    focusBoxAfterRender.current = true;
    turn.mutate({ mode });
  }
  function submit(e?: FormEvent) {
    e?.preventDefault();
    const body = text.trim();
    const mode = thread.at(-1)?.mode;
    if (!body || !mode || locked || pending) return;
    turn.mutate({ mode, text: body });
  }

  return (
    <section aria-labelledby={titleId} className="mt-12 space-y-6">
      <header className="flex flex-col items-center rounded-2xl bg-white/5 px-4 py-8 text-center">
        <Vesica />
        <h2 id={titleId} className="mt-6 text-4xl font-medium tracking-wide">{t('dialog.title')}</h2>
        <p className="mt-2 text-base tracking-wide text-stone-600">{t('dialog.subtitle')}</p>
      </header>
      <button type="button" aria-expanded={expanded} aria-controls={bodyId} onClick={() => setExpanded(!expanded)}
        className="min-h-11 w-full rounded-md border border-stone-400 px-4 text-base font-medium">
        {expanded ? t('dialog.collapse') : t('dialog.open')}
      </button>
      {expanded ? (
        <div id={bodyId} className="space-y-6">
          <p className="text-lg leading-relaxed">{t('dialog.intro')}</p>
          {started ? (
            <>
              <ol className="space-y-4" aria-live="polite">
                {thread.map((m, i) => (
                  <Fragment key={i}>
                    {thread[i - 1]?.mode !== m.mode ? (
                      <li className="flex items-center gap-3 pt-2 text-sm uppercase tracking-[0.2em] text-stone-600">
                        <span aria-hidden="true" className="h-px flex-1 bg-current opacity-40" />
                        {t('dialog.modeDivider', { mode: label(m.mode) })}
                        <span aria-hidden="true" className="h-px flex-1 bg-current opacity-40" />
                      </li>
                    ) : null}
                    <li className={m.role === 'ai' ? 'text-base leading-relaxed' : 'whitespace-pre-wrap border-l-2 border-stone-400 pl-3 text-base text-stone-700'}>
                      <span className="sr-only">{m.role === 'ai' ? t('dialog.guide') : t('dialog.you')}: </span>
                      {m.role === 'ai' ? <AiText text={m.body} /> : m.body}
                    </li>
                  </Fragment>
                ))}
                {pending ? <li className="text-base italic text-stone-600">{t('dialog.thinking')}</li> : null}
              </ol>
              <div role="group" aria-label={t('dialog.switchMode')} className="flex flex-wrap gap-2">
                {modes.map((m) => {
                  const active = m === activeMode;
                  return (
                    <button key={m} type="button" aria-pressed={active} disabled={active || locked || pending} onClick={() => choose(m)} className={chipClass(active)}>
                      {label(m)}
                    </button>
                  );
                })}
              </div>
              <form onSubmit={submit} className="space-y-2">
                <textarea ref={box} value={text} onChange={(e) => setText(e.target.value)} disabled={locked} rows={3} maxLength={2000}
                  placeholder={t('dialog.placeholder')} aria-label={t('dialog.placeholder')}
                  className="w-full rounded-lg border border-stone-400 p-3 text-base disabled:opacity-60"
                  onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) submit(); }} />
                <Button type="submit" disabled={locked || pending || !text.trim()} className="min-h-11 w-full text-base sm:w-auto">{t('dialog.send')}</Button>
              </form>
            </>
          ) : (
            <ul aria-label={t('dialog.modes')} className="divide-y divide-stone-600">
              {modes.map((m) => (
                <li key={m}>
                  <button type="button" onClick={() => choose(m)} disabled={locked || pending}
                    className="flex min-h-11 w-full items-center gap-4 py-5 text-left disabled:opacity-50">
                    <ModeIcon mode={m} />
                    <span className="flex-1">
                      <span className="block text-lg font-medium">{label(m)}</span>
                      <span className="mt-1 block text-base text-stone-600">{t(`dialog.mode.${m}.description`)}</span>
                    </span>
                    <svg aria-hidden="true" focusable="false" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5 shrink-0">
                      <path d="m9 6 6 6-6 6" />
                    </svg>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {turn.error ? (
            <p role="alert" className="text-base text-red-700">{errorText(turn.error, t)}</p>
          ) : null}
          <TurnMeter used={session.dialogTurnsUsed} total={session.dialogTurns} />
        </div>
      ) : null}
    </section>
  );
}
