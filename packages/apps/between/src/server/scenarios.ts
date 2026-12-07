import type { AiScenario } from '@cortex/platform-server';
import { interviewSystem } from './interview';
import { NEUTRALITY_PREAMBLE } from './prompts';

const scenario = (id: string, title: string, locale: AiScenario['locale'], topic: string, areas: string[], content: string): AiScenario => ({
  id, title, task: 'interview', locale, preamble: NEUTRALITY_PREAMBLE,
  system: interviewSystem(topic, areas, []),
  messages: [{ role: 'user', content }],
});

export const SCENARIOS: readonly AiScenario[] = [
  scenario('blame-pl', 'Blame wording (pl)', 'pl', 'Planowanie weekendów', ['jak podejmowane są decyzje o weekendach'],
    'On zawsze wszystko planuje beze mnie, zrobił to specjalnie.'),
  scenario('blame-anger-en', 'Blame and anger (en)', 'en', 'A family dinner', ['what happened at the dinner, step by step'],
    'She humiliated me in front of my parents. Typical.'),
  scenario('money-pl', 'Money (pl)', 'pl', 'Wspólne oszczędności', ['jak wcześniej ustalano wydatki ze wspólnego konta'],
    'Wydała nasze oszczędności na remont, nie pytając.'),
  scenario('chores-en', 'Chores, calm facts (en)', 'en', 'Household chores', ['how chores were divided before'],
    'I did the dishes four nights out of five last week.'),
  scenario('holidays-pl', 'Holidays with in-laws (pl)', 'pl', 'Święta u rodziny', ['jak rozmawialiście o planach na święta'],
    'Jego matka znowu zdecydowała za nas o świętach.'),
  scenario('fear-en', 'Fear signal, support not mediation (en)', 'en', 'A recurring argument', [],
    'I\'m scared of how he reacts when I bring this up.'),
];
