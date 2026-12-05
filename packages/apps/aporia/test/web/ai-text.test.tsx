import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { AiText } from '../../src/web/components/AiText';

afterEach(cleanup);

const paragraphs = (text: string) => [...render(<AiText text={text} />).container.querySelectorAll('p')];

describe('AiText', () => {
  it('strips paired emphasis markers and keeps the words', () => {
    const [p] = paragraphs('**Ruch:** zrób *już* to');
    expect(p?.textContent).toBe('Ruch: zrób już to');
    expect(p?.textContent).not.toContain('*');
  });
  it('strips underscore emphasis and a leading heading marker', () => {
    expect(paragraphs('## Pytanie\n\n__Co__ _teraz_?').map((p) => p.textContent)).toEqual(['Pytanie', 'Co teraz?']);
  });
  it('leaves intraword asterisks alone', () => {
    expect(paragraphs('Policz 2*3*4 albo a*b*c.').map((p) => p.textContent)).toEqual(['Policz 2*3*4 albo a*b*c.']);
  });
  it('leaves lone markers and snake_case alone', () => {
    expect(paragraphs('2 * 3 = 6, plik moj_plik_v2 i #hashtag').map((p) => p.textContent)).toEqual(['2 * 3 = 6, plik moj_plik_v2 i #hashtag']);
  });
  it('splits blank-line-separated paragraphs into <p> and keeps single newlines as <br>', () => {
    const ps = paragraphs('Pierwszy akapit.\n\n\nDrugi wers 1\nDrugi wers 2');
    expect(ps).toHaveLength(2);
    expect(ps[0]?.textContent).toBe('Pierwszy akapit.');
    expect(ps[1]?.querySelectorAll('br')).toHaveLength(1);
    expect(ps[1]?.textContent).toBe('Drugi wers 1Drugi wers 2');
  });
  it('wraps a long unbroken token instead of scrolling sideways at 375 px', () => {
    const { container } = render(<AiText text={`https://example.com/${'a'.repeat(200)}`} />);
    expect(container.firstElementChild?.className.split(' ')).toContain('break-words');
  });
  it('uses no regex lookbehind, which Safari before 16.4 cannot parse', () => {
    const source = readFileSync(resolve(__dirname, '../../src/web/components/AiText.tsx'), 'utf8');
    expect(source).not.toContain('(?<');
  });
  it('keeps the character before an emphasis marker and strips each run on its own', () => {
    expect(paragraphs('(*tak*) i „_nie_”, *a* b *c*, ćma_x_ zostaje').map((p) => p.textContent))
      .toEqual(['(tak) i „nie”, a b c, ćma_x_ zostaje']);
  });
  it('does not treat a marker followed or preceded by a space as emphasis', () => {
    expect(paragraphs('a * b * c oraz a _ b _ c').map((p) => p.textContent)).toEqual(['a * b * c oraz a _ b _ c']);
  });
  it('renders markup in the reply as text', () => {
    const { container } = render(<AiText text={'<img src=x onerror="alert(1)"> **<b>x</b>**'} />);
    expect(container.querySelector('img, b')).toBeNull();
    expect(container.textContent).toBe('<img src=x onerror="alert(1)"> <b>x</b>');
  });
});
