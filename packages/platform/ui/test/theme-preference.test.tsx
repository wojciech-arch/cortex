import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, renderHook } from '@testing-library/react';
import { useThemePreference } from '../src/theme';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

function stubMatchMedia(initial: boolean) {
  let matches = initial;
  const listeners = new Set<() => void>();
  vi.stubGlobal('matchMedia', () => ({
    get matches() { return matches; },
    addEventListener: (_: string, l: () => void) => listeners.add(l),
    removeEventListener: (_: string, l: () => void) => listeners.delete(l),
  }));
  return (next: boolean) => { matches = next; listeners.forEach((l) => l()); };
}

describe('useThemePreference', () => {
  it('keeps the choice in memory when localStorage refuses the write', () => {
    stubMatchMedia(false);
    vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => { throw new Error('quota'); } });
    const { result } = renderHook(() => useThemePreference());
    act(() => result.current.setChoice('dark'));
    expect(result.current.choice).toBe('dark');
    expect(result.current.resolved).toBe('dark');
  });

  it('follows a system colour-scheme change while the choice is auto', () => {
    const setSystemDark = stubMatchMedia(false);
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v); } });
    const { result } = renderHook(() => useThemePreference());
    act(() => result.current.setChoice('auto'));
    expect(result.current.resolved).toBe('light');
    act(() => setSystemDark(true));
    expect(result.current.resolved).toBe('dark');
  });
});
