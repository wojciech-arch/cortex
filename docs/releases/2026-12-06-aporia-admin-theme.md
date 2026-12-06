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

- Migracje 0008–0012 uruchamiają się przy starcie aplikacji. Skrypt `deploy.sh` robi wcześniej kopię zapasową baz w `backups/<znacznik czasu>/`.
- Przed wdrożeniem zrób próbę na kopii bazy produkcyjnej. Próba obejmuje wszystkie migracje 0008–0012.
- **Wycofanie.** Migracje są jednokierunkowe (0008 usuwa kolumny `rule.title` i `rule.body`, 0010 odtwarza tabelę `spread`), więc poprzednia wersja (cf8e508) nie działa na nowej bazie. Samo wycofanie kodu jest niebezpieczne: aplikacja wystartuje, ale zepsuje się rozmowa z AI, manifest i reguły w administracji. Aby wycofać:
  1. Zatrzymaj `cortex` w pm2 (`pm2 stop cortex`).
  2. Rozpakuj kopie sprzed wdrożenia, `backups/<znacznik sprzed wdrożenia>/**/*.db.gz`, do `data/` pod tymi samymi ścieżkami (`gunzip -c <plik>.db.gz > data/<ścieżka>.db`).
  3. Usuń pliki `*.db-wal` i `*.db-shm` obok przywróconych baz.
  4. Wdroż poprzedni commit cf8e508 i uruchom aplikację (`pm2 startOrReload`).
  Zmiany wprowadzone po wdrożeniu (sesje, karty, reguły) giną razem z przywróconą bazą.
