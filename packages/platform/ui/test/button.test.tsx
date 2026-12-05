import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { Button } from '../src/components/Button';

afterEach(cleanup);

const classes = (name: string) => screen.getByRole('button', { name }).className.split(/\s+/);

describe('Button', () => {
  it.each(['primary', 'secondary', 'danger'] as const)('meets the 44 px target and 16 px text as %s', (variant) => {
    render(<Button variant={variant}>Zapisz</Button>);
    expect(classes('Zapisz')).toEqual(expect.arrayContaining(['min-h-11', 'text-base']));
    expect(classes('Zapisz')).not.toContain('text-sm');
  });

  // Tailwind emits .text-sm after .text-base, so a base text-sm would beat any text-base an app appends.
  it('keeps min-h-11 and text-base, and never text-sm, when a className is passed', () => {
    render(<Button className="w-full sm:w-auto">Wyślij</Button>);
    expect(classes('Wyślij')).toEqual(expect.arrayContaining(['min-h-11', 'text-base', 'w-full', 'sm:w-auto']));
    expect(classes('Wyślij')).not.toContain('text-sm');
  });
});
