import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { initI18n } from '@cortex/platform-i18n';
import { Button } from '../src/components/Button';
import { CrisisScreen } from '../src/components/CrisisScreen';
import { Page } from '../src/components/Page';

afterEach(cleanup);

describe('--ui-* variables keep the neutral look outside themed apps', () => {
  it('primary button falls back to stone-900 on stone-50', () => {
    render(<Button>Zapisz</Button>);
    const cls = screen.getByRole('button').className;
    expect(cls).toContain('bg-[var(--ui-primary-bg,#1c1917)]');
    expect(cls).toContain('text-[color:var(--ui-primary-ink,#fafaf9)]');
    expect(cls).toContain('hover:bg-[var(--ui-primary-hover-bg,#44403c)]');
  });

  it('secondary button falls back to stone-700 text, stone-300 ring and stone-100 hover', () => {
    render(<Button variant="secondary">Anuluj</Button>);
    const cls = screen.getByRole('button').className;
    expect(cls).toContain('text-[color:var(--ui-secondary-ink,#44403c)]');
    expect(cls).toContain('ring-[var(--ui-secondary-line,#d6d3d1)]');
    expect(cls).toContain('hover:bg-[var(--ui-secondary-hover-bg,#f5f5f4)]');
  });

  it('danger button falls back to red-700 with white text and red-800 hover', () => {
    render(<Button variant="danger">Usuń</Button>);
    const cls = screen.getByRole('button').className;
    expect(cls).toContain('bg-[var(--ui-danger-bg,#b91c1c)]');
    expect(cls).toContain('text-[color:var(--ui-danger-ink,#ffffff)]');
    expect(cls).toContain('hover:bg-[var(--ui-danger-hover-bg,#991b1b)]');
    expect(cls.split(' ')).toContain('min-h-11');
  });

  it('crisis card falls back to white on stone-300 with inherited ink and stone-600 note', async () => {
    await initI18n('pl');
    render(<CrisisScreen />);
    const cls = screen.getByRole('alert').className;
    expect(cls).toContain('bg-[var(--ui-card-bg,#ffffff)]');
    expect(cls).toContain('border-[var(--ui-card-line,#d6d3d1)]');
    expect(cls).toContain('text-[color:var(--ui-card-ink,inherit)]');
    expect(screen.getByRole('alert').innerHTML).toContain('text-[color:var(--ui-card-muted,#57534e)]');
  });

  it('page heading falls back to the serif stack', () => {
    render(<Page title="Tytuł">x</Page>);
    expect(screen.getByRole('heading').className).toContain("var(--ui-font-heading,ui-serif,Georgia,Cambria,'Times_New_Roman',Times,serif)");
  });
});
