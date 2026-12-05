import { Fragment } from 'react';

const NOT_WORD = '(?<![\\p{L}\\p{N}_])';
const NOT_WORD_AFTER = '(?![\\p{L}\\p{N}_])';

// Only paired markers hugging their text count as emphasis, and single `*`/`_` only at word edges, so "2 * 3",
// "2*3*4" and snake_case survive. Bold runs first so "**x**" is not read as "*" + "*x*" + "*".
const EMPHASIS: readonly RegExp[] = [
  /\*\*(?=\S)(.+?)(?<=\S)\*\*/gu,
  new RegExp(`${NOT_WORD}__(?=\\S)(.+?)(?<=\\S)__${NOT_WORD_AFTER}`, 'gu'),
  new RegExp(`${NOT_WORD}\\*(?=\\S)(.+?)(?<=\\S)\\*${NOT_WORD_AFTER}`, 'gu'),
  new RegExp(`${NOT_WORD}_(?=\\S)(.+?)(?<=\\S)_${NOT_WORD_AFTER}`, 'gu'),
];
const HEADING = /^#{1,6} +/gm;

function toParagraphs(text: string): string[][] {
  const plain = EMPHASIS.reduce((t, re) => t.replace(re, '$1'), text.replace(/\r\n?/g, '\n').replace(HEADING, ''));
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
