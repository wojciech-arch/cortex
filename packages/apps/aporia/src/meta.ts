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
  aiTasks: { reading: { tier: 'reasoning', description: 'Card reading and dialog for one card' } },
} as const;

export const META = parseAppMeta(meta);
