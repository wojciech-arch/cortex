import { parseAppMeta } from '@cortex/platform-core';

export const meta = {
  slug: 'between',
  name: { pl: 'Między słowami', en: 'Between words' },
  description: {
    pl: 'Dwie perspektywy, jedna historia. Każde z was opowiada osobno; ujawniacie się razem.',
    en: 'Two perspectives, one story. Each of you tells it alone; you reveal it together.',
  },
  icon: '/apps/between/icon.svg',
  roles: ['admin', 'member'],
  access: 'link-phrase',
  aiTasks: {
    interview: { tier: 'reasoning', description: 'Asks one side the next question' },
    casefile: { tier: 'regular', description: 'Updates the hidden case file after each answer' },
    story: { tier: 'reasoning', description: 'Writes the shared story at the reveal' },
    topic: { tier: 'regular', description: 'Suggests a neutral wording of the topic' },
  },
} as const;

export const META = parseAppMeta(meta);
