import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { ErrorBoundary } from '../src/components/ErrorBoundary';

function Boom(): JSX.Element { throw new Error('kaput'); }

describe('ErrorBoundary', () => {
  it('contains a thrown child and renders the fallback', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    render(<div><p>outside</p><ErrorBoundary fallback={(e) => <p>failed: {e.message}</p>}><Boom /></ErrorBoundary></div>);
    expect(screen.getByText('outside')).toBeTruthy();
    expect(screen.getByText('failed: kaput')).toBeTruthy();
  });

  it('clears the error when resetKey changes, and keeps children state otherwise', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const view = (k: string, bad: boolean) => (
      <ErrorBoundary resetKey={k} fallback={() => <p>failed</p>}>{bad ? <Boom /> : <p>ok</p>}</ErrorBoundary>
    );
    const { rerender } = render(view('a', true));
    expect(screen.getByText('failed')).toBeTruthy();
    rerender(view('a', false));
    expect(screen.getByText('failed')).toBeTruthy();
    rerender(view('b', false));
    expect(screen.getByText('ok')).toBeTruthy();
  });
});
