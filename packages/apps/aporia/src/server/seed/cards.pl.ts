export type CardGroup = 'major' | 'water' | 'air' | 'fire' | 'earth' | 'arcana' | 'axiom';
export interface CardTextFields { name: string; subtitle: string; potential: string; shadow: string; question: string; move: string }
export interface SeedCard { id: string; group: CardGroup; number: number | null; pl: CardTextFields }

export const SEED_CARDS: readonly SeedCard[] = [
  { id: 'architekt', group: 'major', number: null, pl: {
    name: 'Architekt', subtitle: 'Konstrukcja',
    potential: 'Umiejętność tworzenia struktur, rozwiązywania problemów i przekładania idei na rzeczywistość.',
    shadow: 'Przekonanie, że wszystko da się zaprojektować, zoptymalizować i kontrolować. Budowanie systemów zamiast konfrontowania się z tym, czego nie można zmienić.',
    question: 'Czy rozwiązuję problem, czy tworzę coraz bardziej wyrafinowany sposób, żeby go nie poczuć?',
    move: 'Zidentyfikuj jedną rzecz, której nie da się naprawić kolejną analizą.' } },
  { id: 'sedzia', group: 'major', number: null, pl: {
    name: 'Sędzia', subtitle: 'Osąd',
    potential: 'Umiejętność rozróżniania, oceny sytuacji i podejmowania decyzji zgodnych z własnymi wartościami.',
    shadow: 'Wydawanie wyroków tam, gdzie brakuje informacji. Stosowanie różnych kryteriów wobec siebie i innych, zależnie od tego, jaki wynik jest pożądany.',
    question: 'Czy moje kryteria oceny byłyby takie same, gdybym znajdowała się po drugiej stronie tej sytuacji?',
    move: 'Zastosuj własny argument przeciwko własnemu stanowisku. Sprawdź, co nadal pozostaje prawdziwe.' } },
  { id: 'obserwator', group: 'major', number: null, pl: {
    name: 'Obserwator', subtitle: 'Dystans',
    potential: 'Zdolność do przyglądania się wydarzeniom bez natychmiastowego reagowania. Dostrzeganie zależności niedostępnych z perspektywy uczestnika.',
    shadow: 'Pozostawanie poza doświadczeniem pod pretekstem jego rozumienia. Odkładanie uczestnictwa do momentu uzyskania pewności, która może nigdy nie nadejść.',
    question: 'Czy dystans pozwala mi widzieć więcej, czy pozwala mi mniej ryzykować?',
    move: 'Wskaż sytuację, w której dalsza obserwacja nie dostarczy już informacji potrzebnych do podjęcia decyzji.' } },
  { id: 'pustka', group: 'major', number: null, pl: {
    name: 'Pustka', subtitle: 'Nieokreśloność',
    potential: 'Przestrzeń, w której nie obowiązują jeszcze wcześniejsze definicje, oczekiwania ani zobowiązania.',
    shadow: 'Przymus natychmiastowego wypełnienia braku. Wybieranie czegokolwiek zamiast pozostawania w nieokreśloności.',
    question: 'Czy rzeczywiście czegoś potrzebuję, czy jedynie nie potrafię znieść jego braku?',
    move: 'Pozostaw jedną niepilną kwestię nierozstrzygniętą przez dobę. Obserwuj, jakie impulsy pojawiają się w tym czasie.' } },
  { id: 'tesknota', group: 'water', number: 6, pl: {
    name: 'Tęsknota', subtitle: 'Pamięć i idealizacja',
    potential: 'Zdolność do odczuwania więzi, pamiętania, pielęgnowania ważnych relacji.',
    shadow: 'Przywiązanie do możliwości, która nigdy się nie zmaterializowała. Tęsknota za wyobrażoną wersją człowieka, relacji lub przeszłości.',
    question: 'Czy tęsknię za tym, co było, czy za tym, co miało się wydarzyć?',
    move: 'Zapisz trzy konkretne fakty dotyczące tego, za czym tęsknisz. Bez interpretacji.' } },
  { id: 'nadzieja', group: 'water', number: null, pl: {
    name: 'Nadzieja', subtitle: 'Przywiązanie',
    potential: 'Zdolność do dostrzegania możliwości mimo niesprzyjających okoliczności.',
    shadow: 'Podtrzymywanie możliwości kosztem uznania rzeczywistości. Traktowanie braku rozstrzygnięcia jako dowodu, że pożądany scenariusz nadal jest prawdopodobny.',
    question: 'Jak długo byłabym gotowa żyć w obecnej sytuacji, gdybym wiedziała, że nic się w niej nie zmieni?',
    move: 'Oddziel to, co się rzeczywiście zmienia, od tego, na czego zmianę liczysz.' } },
  { id: 'narracja', group: 'air', number: null, pl: {
    name: 'Narracja', subtitle: 'Interpretacja',
    potential: 'Umiejętność nadawania znaczenia doświadczeniom i łączenia rozproszonych wydarzeń w spójną historię.',
    shadow: 'Selekcjonowanie faktów tak, aby podtrzymywały przyjętą wersję wydarzeń. Mylenie spójności opowieści z jej prawdziwością.',
    question: 'Które fakty muszę pomijać, żeby moja historia nadal miała sens?',
    move: 'Opisz tę samą sytuację na trzy różne sposoby, nie zmieniając żadnego z faktów.' } },
  { id: 'glod', group: 'fire', number: null, pl: {
    name: 'Głód', subtitle: 'Uznanie',
    potential: 'Pragnienie rozwoju, intensywności, przekraczania dotychczasowych możliwości i doświadczania czegoś więcej.',
    shadow: 'Przesuwanie granicy wystarczalności za każdym razem, gdy zostaje osiągnięta. Uzależnianie wartości osiągnięcia od reakcji otoczenia.',
    question: 'Czy nadal chciałabym tego samego, gdyby nikt nigdy się nie dowiedział, że to osiągnęłam?',
    move: 'Wybierz jedno pragnienie. Rozdziel korzyści płynące z jego spełnienia od korzyści płynących z bycia osobą, która je spełniła.' } },
  { id: 'koszt', group: 'earth', number: null, pl: {
    name: 'Koszt', subtitle: 'Inwestycja',
    potential: 'Wytrwałość, odpowiedzialność i zdolność do długoterminowego zaangażowania.',
    shadow: 'Kontynuowanie czegoś wyłącznie dlatego, że zbyt wiele już w to zainwestowano. Obrona przeszłych decyzji kosztem przyszłych możliwości.',
    question: 'Czy wybrałabym to ponownie dzisiaj, gdybym nie miała za sobą całej historii tej decyzji?',
    move: 'Oceń dalsze zaangażowanie, uwzględniając wyłącznie przyszłe koszty i przyszłe korzyści.' } },
];
