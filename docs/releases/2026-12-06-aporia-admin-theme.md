# APORIA: motyw, nagłówek, tłumaczenia i edycja treści (6 grudnia 2026)

## Co nowego dla użytkowników

- **Jasny i ciemny motyw.** W menu w nagłówku jest przełącznik Auto, Jasny, Ciemny. Domyślnie aplikacja podąża za ustawieniem systemu. Wybór zapamiętuje przeglądarka.
- **Nowy nagłówek.** Po lewej logo i nazwa aplikacji, po prawej przycisk **Nowa sesja**, ikona **Dziennik** i menu konta. W menu są język, motyw i wylogowanie. Administratorzy mają tam też wejście do administracji.
- **Układ rozkładu.** Przy rozkładach z co najmniej dwiema kartami karty leżą obok siebie na komputerze, a na telefonie jedna pod drugą. Na komputerze kliknięcie karty odkrywa ją i otwiera jej pełną treść pod rzędem kart.
- **Wgląd Atlasu.** Przy każdej odkrytej karcie jest przycisk **Wgląd Atlasu**. Uruchamia się tylko po kliknięciu, daje hipotezy, wskazówki do odczytania karty i jedno–dwa pytania. Zapisuje się raz i widać go później w dzienniku. Wgląd liczy się do dziennego limitu wywołań AI, ale nie do liczby odpowiedzi w rozmowie.

## Co nowego dla administratorów

- **Język główny i tłumaczenia.** W Ustawieniach wybierasz język główny aplikacji. Każda karta, rozkład i reguła ma jeden edytor w tym języku oraz listę **Tłumaczenie** z innymi językami (kompletne, częściowe, brak). Brakujące pola pokazują tekst w języku głównym.
- **Reguły.** Można je dodawać, zmieniać kolejność, archiwizować i przywracać. Sześć zabezpieczeń nadal jest stałych i tylko do odczytu.
- **Rozkłady.** Można dodawać rozkłady z pozycjami (do 10 aktywnych), archiwizować je i przywracać. Rozkład zaczyna jako szkic; publikacja wymaga co najmniej jednej aktywnej pozycji.
- **Karty.** Można dodawać Arkana (numer 1–99, unikalny) i Aksjomaty, archiwizować je i przywracać, także karty wycofane wcześniej. Zarchiwizowane elementy nie trafiają do nowych sesji, AI ani strony głównej, ale zostają w starych dziennikach. Nic nie jest usuwane na stałe.
- **Symbol karty.** W edytorze widać aktualny symbol i można go zmienić na jeden z 25 z biblioteki albo usunąć.
- **Polskie etykiety.** Formularze administracji mają polskie etykiety zamiast angielskich.

## Uwagi przy wdrożeniu

- Migracje 0008–0012 uruchamiają się przy starcie aplikacji. Skrypt `deploy.sh` robi wcześniej kopię zapasową bazy.
- Zalecamy próbę na kopii bazy produkcyjnej przed wdrożeniem.
