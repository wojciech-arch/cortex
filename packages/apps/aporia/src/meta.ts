import { parseAppMeta } from '@cortex/platform-core';

export const meta = {
  slug: 'aporia',
  name: { pl: 'Aporia', en: 'Aporia' },
  description: {
    pl: 'Karty analitycznego wglądu. Nie przepowiadają — pytają.',
    en: 'Cards for analytical insight. They do not predict; they ask.',
  },
  icon: '/apps/aporia/icon.svg',
  roles: ['admin', 'member'],
  access: 'link-phrase',
  aiTasks: {
    reading: { tier: 'reasoning', description: 'Dialog about the drawn cards' },
    insight: { tier: 'regular', description: 'Wgląd Atlasu: a short reading of one card' },
  },
} as const;

export const META = parseAppMeta(meta);
