import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { initI18n, addAppNamespace } from '@cortex/platform-i18n';
import { aporiaPl } from '../../src/web/locales/pl';
import { aporiaEn } from '../../src/web/locales/en';
import { RevealCard } from '../../src/web/components/RevealCard';

const card = { id: 'architekt', group: 'major' as const, number: null, name: 'Architekt', subtitle: 'Konstrukcja', potential: 'P', shadow: 'S', question: 'Q?', move: 'M' };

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

  it('does not take focus when it mounts already revealed', () => {
    render(<RevealCard card={card} revealed onReveal={() => {}} />);
    expect(document.activeElement).toBe(document.body);
  });
});
