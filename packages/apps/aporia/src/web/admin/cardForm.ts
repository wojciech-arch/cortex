import type { CardGroup, CardTexts } from '../api';

export const GROUPS: CardGroup[] = ['arcana', 'axiom', 'major', 'water', 'air', 'fire', 'earth'];
export const FIELDS: (keyof CardTexts)[] = ['name', 'subtitle', 'archetype', 'essence', 'potential', 'shadow', 'question', 'move', 'authorNotes'];
export const SHORT_FIELDS: (keyof CardTexts)[] = ['name', 'subtitle', 'archetype'];
export const REQUIRED_STRINGS: (keyof CardTexts)[] = ['name', 'subtitle', 'question'];
export const INPUT_CLASS = 'mt-1 block min-h-11 rounded border p-2 text-base';

export function readTexts(f: FormData): CardTexts {
  const value = (k: keyof CardTexts) => String(f.get(k) ?? '').trim();
  const optional = (k: keyof CardTexts) => value(k) || null;
  return {
    name: value('name'), subtitle: value('subtitle'), archetype: optional('archetype'), essence: optional('essence'),
    potential: optional('potential'), shadow: optional('shadow'), question: value('question'), move: optional('move'), authorNotes: optional('authorNotes'),
  };
}
