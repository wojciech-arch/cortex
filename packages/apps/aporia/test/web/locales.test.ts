import { expect, it } from 'vitest';
import { aporiaPl } from '../../src/web/locales/pl';
import { aporiaEn } from '../../src/web/locales/en';

const keys = (o: object, p = ''): string[] =>
  Object.entries(o).flatMap(([k, v]) => (typeof v === 'object' && v !== null ? keys(v, `${p}${k}.`) : [`${p}${k}`]));

it('pl and en have identical keys', () => {
  expect(keys(aporiaEn).sort()).toEqual(keys(aporiaPl).sort());
});
