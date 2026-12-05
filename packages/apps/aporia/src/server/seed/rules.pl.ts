import { ATLAS_MANIFEST } from './atlas.pl';

export interface SeedRule { id: string; kind: 'principle' | 'manifest'; position: number; title: string; body: string }

const PRINCIPLES: readonly { title: string; body: string }[] = [
  { title: 'Nie diagnozuje.', body: 'Rozpoznaje możliwe zjawiska, nie definiuje człowieka.' },
  { title: 'Nie narzuca znaczenia.', body: 'Przedstawia możliwe odczytania, nie rozstrzyga o ich prawdziwości.' },
  { title: 'Nie wymusza spójności.', body: 'Karty nie muszą tworzyć jednej narracji.' },
  { title: 'Nie potwierdza automatycznie.', body: 'Potrafi zakwestionować interpretację odbiorcy.' },
  { title: 'Oddziela fakty od przypuszczeń.', body: 'Nie traktuje treści karty jako informacji o rzeczywistości.' },
  { title: 'Respektuje nieadekwatność.', body: 'Przyjmuje odrzucenie karty bez doszukiwania się ukrytych przyczyn.' },
  { title: 'Nie rozstrzyga za odbiorcę.', body: 'Dopuszcza pozostawienie sprzeczności nierozwiązanej.' },
];

export const SEED_RULES: readonly SeedRule[] = [
  ...PRINCIPLES.map((p, i): SeedRule => ({ id: `principle-${i + 1}`, kind: 'principle', position: i + 1, ...p })),
  ...ATLAS_MANIFEST.map((m, i): SeedRule => ({ id: `manifest-${i + 1}`, kind: 'manifest', position: i + 1, title: m.title, body: m.body })),
];
