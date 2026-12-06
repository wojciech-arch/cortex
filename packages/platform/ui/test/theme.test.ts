import { describe, expect, it } from 'vitest';
import { readThemeChoice, resolveTheme } from '../src/theme';

describe('resolveTheme', () => {
  it('follows the system in auto', () => {
    expect(resolveTheme('auto', true)).toBe('dark');
    expect(resolveTheme('auto', false)).toBe('light');
  });
  it('lets an explicit choice win', () => {
    expect(resolveTheme('light', true)).toBe('light');
    expect(resolveTheme('dark', false)).toBe('dark');
  });
});

describe('readThemeChoice', () => {
  it('reads a stored choice', () => {
    expect(readThemeChoice({ getItem: () => 'dark' })).toBe('dark');
    expect(readThemeChoice({ getItem: () => 'light' })).toBe('light');
  });
  it('falls back to auto', () => {
    expect(readThemeChoice(null)).toBe('auto');
    expect(readThemeChoice({ getItem: () => 'sepia' })).toBe('auto');
    expect(readThemeChoice({ getItem: () => null })).toBe('auto');
    expect(readThemeChoice({ getItem: () => { throw new Error('blocked'); } })).toBe('auto');
  });
});
