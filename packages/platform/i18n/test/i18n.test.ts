import { describe, expect, it } from 'vitest';
import { commonEn, commonPl, initI18n, addAppNamespace } from '../src';

const keys = (o: object, p = ''): string[] =>
  Object.entries(o).flatMap(([k, v]) => (typeof v === 'object' && v !== null ? keys(v, `${p}${k}.`) : [`${p}${k}`]));

describe('common resources', () => {
  it('pl and en have the same keys', () => {
    expect(keys(commonPl).sort()).toEqual(keys(commonEn).sort());
  });
  it('uses Polish plural forms', async () => {
    const i18n = await initI18n('pl');
    expect(i18n.t('common:count.cards', { count: 1 })).toBe('1 karta');
    expect(i18n.t('common:count.cards', { count: 3 })).toBe('3 karty');
    expect(i18n.t('common:count.cards', { count: 5 })).toBe('5 kart');
  });
  it('loads an app namespace lazily', async () => {
    const i18n = await initI18n('en');
    await addAppNamespace('demo', { pl: async () => ({ hi: 'cześć' }), en: async () => ({ hi: 'hello' }) }, 'en');
    expect(i18n.t('demo:hi')).toBe('hello');
  });
});
