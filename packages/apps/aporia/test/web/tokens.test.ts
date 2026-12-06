import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { TOKENS, IVORY, type TokenName } from '../../src/web/tokens';

const channel = (hex: string, i: number) => {
  const v = parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16) / 255;
  return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
};
const luminance = (hex: string) => 0.2126 * channel(hex, 0) + 0.7152 * channel(hex, 1) + 0.0722 * channel(hex, 2);
const contrast = (a: string, b: string) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
};

const css = readFileSync(resolve(import.meta.dirname, '../../src/web/aporia.css'), 'utf8');
const block = (selector: string) => {
  const start = css.indexOf(`${selector} {`);
  expect(start, `missing ${selector}`).toBeGreaterThanOrEqual(0);
  return css.slice(start, css.indexOf('}', start));
};

describe.each(['dark', 'light'] as const)('%s tokens', (mode) => {
  const t = TOKENS[mode];
  it.each([
    ['ink', 'bg'], ['muted', 'bg'], ['alert', 'bg'], ['ink', 'card'], ['label', 'card'],
  ] as const)('%s on %s meets WCAG AA', (fg, bg) => {
    expect(contrast(t[fg], t[bg])).toBeGreaterThanOrEqual(4.5);
  });

  it('keeps ivory text readable on the accent', () => {
    expect(contrast(IVORY, t.accent)).toBeGreaterThanOrEqual(4.5);
  });

  it('is declared verbatim in aporia.css', () => {
    const selector = `.aporia-theme[data-theme='${mode}']`;
    const body = block(selector);
    for (const name of Object.keys(t) as TokenName[]) {
      expect(body).toContain(`--aporia-${name}: ${t[name]};`);
    }
  });
});

describe('aporia.css', () => {
  it('uses dark as the default theme', () => {
    const body = block('.aporia-theme');
    for (const [name, value] of Object.entries(TOKENS.dark)) expect(body).toContain(`--aporia-${name}: ${value};`);
  });

  it('sets the platform chrome variables for both modes and never targets platform utility classes', () => {
    for (const mode of ['dark', 'light']) {
      const body = block(`.aporia-theme[data-theme='${mode}']`);
      for (const v of ['--chrome-bg', '--chrome-ink', '--chrome-line', '--chrome-pressed-bg', '--chrome-pressed-ink']) expect(body).toContain(v);
    }
    expect(css).not.toMatch(/\.(text|bg|border)-(stone|red|amber)/);
  });
});
