import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { commonEn, commonPl, initI18n, addAppNamespace, getInitialLocale, setLocale, createNamespaceHook, type CommonResources } from '../src';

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

describe('setLocale', () => {
  it('loads already-added app namespaces for the new locale', async () => {
    const i18n = await initI18n('pl');
    await addAppNamespace('demo2', { pl: async () => ({ hi: 'cześć' }), en: async () => ({ hi: 'hello' }) }, 'pl');
    expect(i18n.t('demo2:hi')).toBe('cześć');
    await setLocale('en');
    expect(i18n.t('demo2:hi')).toBe('hello');
  });
});

describe('setLocale with a failing app loader', () => {
  it('still switches language and persists it', async () => {
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) });
    const i18n = await initI18n('pl');
    await addAppNamespace('flaky', { pl: async () => ({ hi: 'cześć' }), en: async () => { throw new Error('chunk failed'); } }, 'pl');
    await setLocale('en');
    expect(i18n.language).toBe('en');
    expect(store.get('cortex.locale')).toBe('en');
    vi.unstubAllGlobals();
  });
});

describe('getInitialLocale', () => {
  const setNav = (language: string) => vi.stubGlobal('navigator', { language });
  const store = new Map<string, string>();
  beforeEach(() => {
    store.clear();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('prefers stored over navigator over default', () => {
    setNav('en-US');
    expect(getInitialLocale()).toBe('en');
    store.set('cortex.locale', 'pl');
    expect(getInitialLocale()).toBe('pl');
    store.clear();
    setNav('de-DE');
    expect(getInitialLocale()).toBe('pl');
  });
  it('ignores an invalid stored value', () => {
    setNav('en-US');
    store.set('cortex.locale', 'xx');
    expect(getInitialLocale()).toBe('en');
  });
  it('falls through when storage throws', async () => {
    setNav('en-US');
    vi.stubGlobal('localStorage', { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); } });
    expect(getInitialLocale()).toBe('en');
    await expect(setLocale('en')).resolves.toBeUndefined();
  });
});

describe('typed keys', () => {
  it('rejects unknown keys at compile time', () => {
    const useT = createNamespaceHook<CommonResources>('common');
    const check = (t: ReturnType<typeof useT>) => {
      t('nav.signOut');
      // @ts-expect-error unknown key must not type-check
      t('nav.missing');
    };
    expect(check).toBeTypeOf('function');
  });
});
