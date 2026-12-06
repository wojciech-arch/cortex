import { cloneElement, useId, type ReactElement } from 'react';

export const FIELD_CLASS = 'mt-1 block min-h-11 w-full rounded border p-2 text-base';

interface LabelledProps { 'aria-labelledby'?: string; 'aria-describedby'?: string }

interface Props {
  label: string;
  /** The main-language text, shown read-only above the input while a translation is edited. Omit it when editing the main language. */
  source?: string | null;
  children: ReactElement<LabelledProps>;
}

export function FieldWithSource({ label, source, children }: Props) {
  const labelId = useId();
  const sourceId = useId();
  const hasSource = source !== undefined;
  return (
    <div className="space-y-1">
      <span id={labelId} className="block text-base">{label}</span>
      {hasSource ? <p id={sourceId} className="whitespace-pre-wrap text-base text-stone-600">{source?.trim() ? source : '—'}</p> : null}
      {cloneElement(children, { 'aria-labelledby': labelId, ...(hasSource ? { 'aria-describedby': sourceId } : {}) })}
    </div>
  );
}
