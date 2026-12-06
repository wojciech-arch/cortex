import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ARCANA_FACE, ARCANA_ART_INK, TOKENS, IVORY, UI_VARS, type TokenName } from '../../src/web/tokens';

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
// Matches the selector at the start of a line, so a short selector never hits the tail of a longer one.
const block = (selector: string) => {
  const start = `\n${css}`.indexOf(`\n${selector} {`);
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

  it.each([
    ['--ui-primary-ink', '--ui-primary-bg'], ['--ui-primary-ink', '--ui-primary-hover-bg'],
    ['--ui-secondary-ink', '--ui-secondary-hover-bg'], ['--ui-card-ink', '--ui-card-bg'], ['--ui-card-muted', '--ui-card-bg'],
    ['--ui-danger-ink', '--ui-danger-bg'], ['--ui-danger-ink', '--ui-danger-hover-bg'],
  ] as const)('%s on %s meets WCAG AA', (fg, bg) => {
    const resolve = (v: keyof typeof UI_VARS) => (UI_VARS[v] === 'ivory' ? IVORY : t[UI_VARS[v]]);
    expect(contrast(resolve(fg), resolve(bg))).toBeGreaterThanOrEqual(4.5);
  });

  it('is declared verbatim in aporia.css', () => {
    const selector = `.aporia-theme[data-theme='${mode}']`;
    const body = block(selector);
    for (const name of Object.keys(t) as TokenName[]) {
      expect(body).toContain(`--aporia-${name}: ${t[name]};`);
    }
  });
});

describe.each(['dark', 'light'] as const)('%s arcana face', (mode) => {
  const face = { ...TOKENS[mode], ...ARCANA_FACE[mode] };
  it.each([['ink', 'card'], ['muted', 'card'], ['label', 'card']] as const)('%s on the face meets WCAG AA', (fg, bg) => {
    expect(contrast(face[fg], face[bg])).toBeGreaterThanOrEqual(4.5);
  });
  it('keeps the ink-coloured card art visible on the face', () => {
    expect(contrast(ARCANA_ART_INK, face.card)).toBeGreaterThanOrEqual(4.5);
  });
});

describe('arcana and axiom faces', () => {
  it('paints the arcana face ivory with ink text in dark mode, as the spec table says', () => {
    expect(ARCANA_FACE.dark.card).toBe(IVORY);
    expect(ARCANA_FACE.dark.ink).toBe(TOKENS.light.ink);
    const body = block(".aporia-theme:not([data-theme='light']) .aporia-face[data-variant='arcana']");
    for (const [name, value] of Object.entries(ARCANA_FACE.dark)) expect(body).toContain(`--aporia-${name}: ${value};`);
  });
  it('draws the arcana face from the card token and the axiom face from the accent, in both modes', () => {
    expect(block(".aporia-face[data-variant='arcana']")).toContain('background-color: var(--aporia-card);');
    expect(block(".aporia-face[data-variant='arcana']")).toContain('color: var(--aporia-ink);');
    expect(block(".aporia-face[data-variant='axiom']")).toContain('background-color: var(--aporia-accent);');
    expect(block(".aporia-face[data-variant='axiom']")).toContain('color: var(--aporia-ivory);');
  });
});

describe('aporia.css', () => {
  it('declares the ivory constant and maps every --ui-* variable in both modes', () => {
    expect(block('.aporia-theme')).toContain(`--aporia-ivory: ${IVORY};`);
    for (const mode of ['dark', 'light']) {
      const body = block(`.aporia-theme[data-theme='${mode}']`);
      for (const [name, token] of Object.entries(UI_VARS)) expect(body).toContain(`${name}: var(--aporia-${token});`);
      expect(body).toContain('--ui-danger-bg:');
      expect(body).toContain('--ui-font-heading:');
    }
  });

  it('uses dark as the default theme', () => {
    const body = block('.aporia-theme');
    for (const [name, value] of Object.entries(TOKENS.dark)) expect(body).toContain(`--aporia-${name}: ${value};`);
  });

  it('sets the platform chrome variables for both modes and never targets platform utility classes', () => {
    for (const mode of ['dark', 'light']) {
      const body = block(`.aporia-theme[data-theme='${mode}']`);
      for (const v of ['--chrome-bg', '--chrome-ink', '--chrome-line', '--chrome-pressed-bg', '--chrome-pressed-ink', '--chrome-alert']) expect(body).toContain(v);
    }
    expect(css).not.toMatch(/\.(text|bg|border)-(stone|red|amber)/);
  });
});
