import { describe, expect, it } from 'vitest';
import { parseAppMeta, isLocale } from '../src';

const valid = {
  slug: 'aporia',
  name: { pl: 'Aporia', en: 'Aporia' },
  description: { pl: 'Talia', en: 'Deck' },
  icon: '/aporia/icon.svg',
  roles: ['admin', 'member'],
  access: 'link-phrase',
  aiTasks: { reading: { tier: 'reasoning', description: 'Card reading' } },
};

describe('parseAppMeta', () => {
  it('accepts a valid manifest', () => {
    expect(parseAppMeta(valid).slug).toBe('aporia');
  });
  it('rejects a bad slug with a fix hint', () => {
    expect(() => parseAppMeta({ ...valid, slug: 'Aporia!' })).toThrow(/slug.*Fix meta\.ts/);
  });
  it('rejects reserved slugs', () => {
    expect(() => parseAppMeta({ ...valid, slug: 'admin' })).toThrow(/reserved/);
  });
  it('requires admin and member roles', () => {
    expect(() => parseAppMeta({ ...valid, roles: ['member'] })).toThrow(/admin/);
  });
  it('requires both locales in names', () => {
    expect(() => parseAppMeta({ ...valid, name: { pl: 'Aporia' } })).toThrow(/name\.en/);
  });
  it('rejects unknown keys', () => {
    expect(() => parseAppMeta({ ...valid, extra: 1 })).toThrow();
  });
});

describe('isLocale', () => {
  it('narrows only pl and en', () => {
    expect(isLocale('pl')).toBe(true);
    expect(isLocale('de')).toBe(false);
    expect(isLocale(3)).toBe(false);
  });
});
