import { existsSync, readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { initI18n, addAppNamespace } from '@cortex/platform-i18n';
import { aporiaPl } from '../../src/web/locales/pl';
import { aporiaEn } from '../../src/web/locales/en';
import { RevealCard } from '../../src/web/components/RevealCard';
import { CardView } from '../../src/web/components/CardView';
import type { CardView as Card } from '../../src/web/api';
import { ATLAS_CARDS, type AtlasCard } from '../../src/server/seed/atlas.pl';

const card = { id: 'architekt', group: 'major' as const, number: null, name: 'Architekt', subtitle: 'Konstrukcja', essence: null, potential: 'P', shadow: 'S', question: 'Q?', move: 'M', imagePath: null };
const axiom = { id: 'axiom-czas', group: 'axiom' as const, number: null, name: 'CZAS', subtitle: 'Kwestionuje trwałość', essence: 'E', potential: null, shadow: null, question: 'Q?', move: null, imagePath: '/apps/aporia/cards/axiom-czas.svg' };

afterEach(cleanup);

beforeAll(async () => {
  await initI18n('pl');
  await addAppNamespace('aporia', { pl: async () => aporiaPl, en: async () => aporiaEn }, 'pl');
});

describe('RevealCard', () => {
  it('shows a reveal button, then the four labelled sections', () => {
    let revealed = false;
    const { rerender } = render(<RevealCard card={card} revealed={revealed} onReveal={() => { revealed = true; }} />);
    expect(screen.queryByText('Q?')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Odkryj kartę/ }));
    rerender(<RevealCard card={card} revealed={revealed} onReveal={() => {}} />);
    for (const label of ['Potencjał', 'Cień', 'Pytanie konfrontacyjne', 'Ruch']) expect(screen.getByText(label)).toBeTruthy();
    expect(screen.getByRole('heading', { name: /Architekt/ })).toBeTruthy();
  });

  it('moves focus to the revealed card', () => {
    const { rerender } = render(<RevealCard card={card} revealed={false} onReveal={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: /Odkryj kartę/ }));
    rerender(<RevealCard card={card} revealed onReveal={() => {}} />);
    expect(document.activeElement).toBe(screen.getByRole('heading', { name: /Architekt/ }).closest('[tabindex="-1"]'));
  });

  it('shows only the parts an axiom has', () => {
    render(<RevealCard card={axiom} revealed onReveal={() => {}} />);
    for (const label of ['Esencja', 'Interwencja']) expect(screen.getByText(label)).toBeTruthy();
    for (const label of ['Potencjał', 'Cień', 'Ruch', 'Pytanie konfrontacyjne']) expect(screen.queryByText(label)).toBeNull();
    expect(document.body.textContent).not.toContain('null');
  });

  it('does not take focus when it mounts already revealed', () => {
    render(<RevealCard card={card} revealed onReveal={() => {}} />);
    expect(document.activeElement).toBe(document.body);
  });
});

const atlasView = (id: string): Card => {
  const c = ATLAS_CARDS.find((a) => a.id === id) as AtlasCard;
  return {
    id: c.id, group: c.group, number: c.number, name: c.pl.keyword, subtitle: c.pl.tension, essence: c.pl.essence,
    potential: c.pl.potential, shadow: c.pl.shadow, question: c.pl.question, move: c.pl.move, imagePath: `/apps/aporia/cards/${c.id}.svg`,
  };
};

describe('CardView', () => {
  it('renders an arcana face with signature, symbol, keyword and tension, then the body parts', () => {
    render(<CardView card={atlasView('arcana-01')} />);
    expect(screen.getByText('A P O R I A')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'KONSTRUKCJA' })).toBeTruthy();
    expect(screen.getByText('Porządek i nieprzewidywalność')).toBeTruthy();
    for (const label of ['Esencja', 'Potencjał', 'Cień', 'Pytanie konfrontacyjne', 'Ruch']) expect(screen.getByText(label)).toBeTruthy();
    const img = document.querySelector('img');
    expect(img?.getAttribute('src')).toBe('/apps/aporia/cards/arcana-01.svg');
    expect(img?.getAttribute('alt')).toBe('');
  });

  it('never shows the archetype', () => {
    render(<CardView card={atlasView('arcana-01')} />);
    expect(document.body.textContent).not.toContain('Architekt');
  });

  it('shows an axiom with its essence and the question as INTERWENCJA, on the red variant', () => {
    render(<CardView card={atlasView('axiom-czas')} />);
    expect(screen.getByRole('heading', { name: 'CZAS' })).toBeTruthy();
    for (const label of ['Esencja', 'Interwencja']) expect(screen.getByText(label)).toBeTruthy();
    for (const label of ['Potencjał', 'Cień', 'Ruch', 'Pytanie konfrontacyjne']) expect(screen.queryByText(label)).toBeNull();
    expect(screen.getByRole('article').dataset.variant).toBe('axiom');
    expect(document.body.textContent).not.toContain('Przemijanie');
  });

  it('marks arcana as the ivory variant', () => {
    render(<CardView card={atlasView('arcana-22')} />);
    expect(screen.getByRole('article').dataset.variant).toBe('arcana');
  });

  it('paints every face through the shared face class, so dark mode keeps arcana ivory and axioms on the accent', () => {
    for (const c of [atlasView('arcana-01'), atlasView('axiom-czas'), card]) {
      render(<CardView card={c} />);
      expect(screen.getByRole('article').className.split(' ')).toContain('aporia-face');
      cleanup();
    }
  });

  it('keeps the text-only layout for a legacy card without a symbol', () => {
    render(<CardView card={card} />);
    expect(document.querySelector('img')).toBeNull();
    expect(screen.getByRole('heading', { name: /Architekt/ })).toBeTruthy();
    const article = screen.getByRole('article');
    expect(article.dataset.variant).toBe('arcana');
    expect(article.className).toContain('aporia-card');
    expect(article.className).not.toContain('bg-stone-50');
  });

  it('keeps the atlas arcana face for an arcanum with no symbol, and shows a number past 22', () => {
    const noSymbol: Card = { ...atlasView('arcana-01'), id: 'arcana-30', number: 30, name: 'PRÓG', imagePath: null };
    render(<CardView card={noSymbol} />);
    const article = screen.getByRole('article');
    expect(article.dataset.variant).toBe('arcana');
    expect(screen.getByText('A P O R I A')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'PRÓG' })).toBeTruthy();
    expect(screen.getByText('XXX')).toBeTruthy();
    expect(document.querySelector('img')).toBeNull();
    expect(document.body.textContent).not.toContain('undefined');
  });

  it('numbers arcana 1 to 99 in Roman numerals', () => {
    for (const [n, roman] of [[1, 'I'], [22, 'XXII'], [23, 'XXIII'], [49, 'XLIX'], [99, 'XCIX']] as const) {
      render(<CardView card={{ ...atlasView('arcana-01'), number: n, imagePath: null }} />);
      expect(screen.getByText(roman)).toBeTruthy();
      cleanup();
    }
  });

  it('keeps the accent face and the Interwencja label for an axiom with no symbol', () => {
    render(<CardView card={{ ...atlasView('axiom-czas'), imagePath: null }} />);
    expect(screen.getByRole('article').dataset.variant).toBe('axiom');
    expect(screen.getByText('Interwencja')).toBeTruthy();
    expect(screen.queryByText('Pytanie konfrontacyjne')).toBeNull();
    expect(screen.queryByText(/Aksjomat ·/)).toBeNull();
    expect(document.querySelector('img')).toBeNull();
  });

  it('fits a 375 px phone: full width, no fixed width, body text at least 16 px', () => {
    render(<CardView card={atlasView('arcana-01')} />);
    const article = screen.getByRole('article');
    expect(article.className).toContain('w-full');
    expect(article.className).not.toMatch(/(^|\s)w-\[|min-w-\[/);
    for (const dd of Array.from(article.querySelectorAll('dd'))) expect(dd.className).toContain('text-base');
  });
});

describe('atlas card symbols', () => {
  const dir = resolve(import.meta.dirname, '../../public/cards');
  it.each(ATLAS_CARDS.map((c) => c.id))('%s.svg is a small, square, text-free SVG with themeable colours', (id) => {
    const file = resolve(dir, `${id}.svg`);
    expect(existsSync(file), `missing ${file}`).toBe(true);
    expect(statSync(file).size).toBeLessThan(20 * 1024);
    const src = readFileSync(file, 'utf8');
    expect(src).not.toContain('<use');
    expect(src).not.toContain('<text');
    expect(src).not.toMatch(/rgb\(/);
    const doc = new DOMParser().parseFromString(src, 'image/svg+xml');
    expect(doc.querySelector('parsererror')).toBeNull();
    expect(doc.documentElement.nodeName).toBe('svg');
    const [, , w, h] = (doc.documentElement.getAttribute('viewBox') ?? '').split(/\s+/).map(Number);
    expect(w).toBeGreaterThan(0);
    expect(w).toBe(h);
    expect(doc.querySelectorAll('path, circle, line, ellipse, polyline, polygon, rect').length).toBeGreaterThan(0);
  });
});
