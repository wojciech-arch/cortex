import { expect, it } from 'vitest';
import { betweenPl } from '../../src/web/locales/pl';
import { betweenEn } from '../../src/web/locales/en';
import { meta } from '../../src/meta';

const keys = (o: object, p = ''): string[] =>
  Object.entries(o).flatMap(([k, v]) => (typeof v === 'object' && v !== null ? keys(v, `${p}${k}.`) : [`${p}${k}`]));

it('pl and en have identical keys', () => {
  expect(keys(betweenEn).sort()).toEqual(keys(betweenPl).sort());
});

it('names every AI task of the app meta in both languages, for the platform AI panel', () => {
  for (const task of Object.keys(meta.aiTasks)) {
    for (const locale of [betweenPl, betweenEn]) {
      const texts: Record<string, { label: string; description: string } | undefined> = locale.aiTasks;
      expect(texts[task]?.label).toBeTruthy();
      expect(texts[task]?.description).toBeTruthy();
    }
  }
});
