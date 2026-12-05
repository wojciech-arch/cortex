export interface SeedSpread {
  slug: string;
  cardCount: number;
  status: 'draft' | 'published';
  pl: { name: string; purpose: string; positions: { label: string; meaning: string }[] };
}

export const SEED_SPREADS: readonly SeedSpread[] = [
  { slug: 'pojedynczy-wglad', cardCount: 1, status: 'published', pl: {
    name: 'Pojedynczy wgląd', purpose: 'Jedna karta, jedna perspektywa na to, z czym przychodzisz.',
    positions: [{ label: 'Perspektywa', meaning: 'Soczewka, przez którą warto spojrzeć na sytuację.' }] } },
  { slug: 'slepy-punkt', cardCount: 3, status: 'draft', pl: {
    name: 'Ślepy punkt', purpose: 'Gdy własna interpretacja wydaje się wyjątkowo oczywista.',
    positions: [
      { label: 'Co zakładam', meaning: 'Założenie, które przyjmuję bez sprawdzania.' },
      { label: 'Czego nie widzę', meaning: 'To, co moja obecna narracja pomija.' },
      { label: 'Co mogę sprawdzić', meaning: 'Obserwacja lub eksperyment, który przetestuje założenie.' },
    ] } },
  { slug: 'anatomia-decyzji', cardCount: 5, status: 'draft', pl: {
    name: 'Anatomia decyzji', purpose: 'Trudny wybór, w którym żadna opcja nie jest pozbawiona kosztów.',
    positions: [
      { label: 'Czego naprawdę chcę', meaning: 'Pragnienie pod deklarowanym celem.' },
      { label: 'Koszt wyboru', meaning: 'Co tracę, jeśli wybiorę.' },
      { label: 'Koszt rezygnacji', meaning: 'Co tracę, jeśli nie wybiorę.' },
      { label: 'Czego się obawiam', meaning: 'Obawa, która kieruje decyzją.' },
      { label: 'Co już wiem', meaning: 'Wiedza, którą mam, a której nie używam.' },
    ] } },
];
