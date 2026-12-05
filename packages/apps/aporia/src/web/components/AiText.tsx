import { Fragment } from 'react';

// No lookbehind anywhere: Safari before 16.4 fails to parse it, which would break the whole app chunk. The left word
// boundary is captured and put back instead, and `\S(?:.*?\S)??` is the shortest run that starts and ends on non-space.
const BOUNDARY_BEFORE = '(^|[^\\p{L}\\p{N}_])';
const NOT_WORD_AFTER = '(?![\\p{L}\\p{N}_])';
const INNER = '(\\S(?:.*?\\S)??)';
const edgeMarker = (marker: string): RegExp => new RegExp(`${BOUNDARY_BEFORE}${marker}${INNER}${marker}${NOT_WORD_AFTER}`, 'gu');

// Only paired markers hugging their text count as emphasis, and single `*`/`_` only at word edges, so "2 * 3",
// "2*3*4" and snake_case survive. Bold runs first so "**x**" is not read as "*" + "*x*" + "*".
const EMPHASIS: readonly [RegExp, string][] = [
  [new RegExp(`\\*\\*${INNER}\\*\\*`, 'gu'), '$1'],
  [edgeMarker('__'), '$1$2'],
  [edgeMarker('\\*'), '$1$2'],
  [edgeMarker('_'), '$1$2'],
];
const HEADING = /^#{1,6} +/gm;

function toParagraphs(text: string): string[][] {
  const plain = EMPHASIS.reduce((t, [re, to]) => t.replace(re, to), text.replace(/\r\n?/g, '\n').replace(HEADING, ''));
  return plain.split(/\n[ \t]*\n/).map((p) => p.trim()).filter(Boolean).map((p) => p.split('\n'));
}

/** Renders an AI reply as plain paragraphs, dropping stray markdown emphasis the model was told not to use. */
export function AiText({ text }: { text: string }) {
  return (
    <div className="space-y-2 break-words">
      {toParagraphs(text).map((lines, i) => (
        <p key={i}>{lines.map((line, j) => <Fragment key={j}>{j > 0 ? <br /> : null}{line}</Fragment>)}</p>
      ))}
    </div>
  );
}
