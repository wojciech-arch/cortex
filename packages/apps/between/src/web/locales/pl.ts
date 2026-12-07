export const betweenPl = {
  aiTasks: {
    interview: { label: 'Rozmowa', description: 'Zadaje jednej stronie kolejne pytanie.' },
    casefile: { label: 'Akta sprawy', description: 'Po każdej odpowiedzi aktualizuje ukryte akta.' },
    story: { label: 'Historia', description: 'Przy ujawnieniu pisze wspólną historię.' },
    topic: { label: 'Temat', description: 'Proponuje neutralne brzmienie tematu.' },
  },
  home: {
    title: 'Między słowami', new: 'Nowa rozmowa', empty: 'Nie masz jeszcze żadnej rozmowy. Zacznij nową albo otwórz link od drugiej osoby.',
    claimFailed: 'Nie udało się przyjąć zaproszenia.', retry: 'Spróbuj ponownie', loading: 'Wczytywanie…',
  },
  status: {
    yourTurn: 'Twoja kolej', waitingForThem: 'Czekasz na drugą osobę', revealed: 'Historia gotowa', paused: 'Wstrzymana', closed: 'Zamknięta',
    invited: 'zaproszenie czeka', joined: 'dołączyła(-ł)', talking: 'rozmawia', done: 'skończyła(-ł)', writing: 'Historia jest pisana',
  },
  new: {
    topicLabel: 'O czym chcesz porozmawiać?', topicHelp: 'Opisz temat jednym neutralnym zdaniem. Druga osoba go zobaczy, więc unikaj oceniania.',
    suggest: 'Zaproponuj neutralne sformułowanie', useSuggestion: 'Użyj tego', keepMine: 'Zostaw moje', create: 'Utwórz rozmowę',
    counter: '{{count}} / 200', suggestionLabel: 'Propozycja', openDiscussion: 'Przejdź do rozmowy',
  },
  invite: {
    title: 'Link zaproszenia', help: 'Wyślij ten link drugiej osobie. Zadziała jeden raz i przez 7 dni.', copy: 'Skopiuj link', copied: 'Skopiowano',
    copyFailed: 'Nie udało się skopiować. Zaznacz link ręcznie i skopiuj go.', renew: 'Utwórz nowy link', renewConfirm: 'Stary link przestanie działać. Utworzyć nowy?',
    renewYes: 'Tak, utwórz nowy', cancel: 'Anuluj', none: 'Ten link wygasł lub został użyty. Utwórz nowy, jeśli druga osoba jeszcze nie dołączyła.',
  },
  talk: {
    placeholder: 'Napisz, co się wydarzyło…', send: 'Wyślij', retry: 'Spróbuj ponownie',
    notTherapist: 'Nie jestem terapeutą i nikogo nie oceniam. Pytam o to, co się wydarzyło, i o to, co czujesz.',
    close: 'Zamknij rozmowę', closeConfirm: 'Zamknięcie kończy rozmowę dla Was obojga. Nic nie zostanie ujawnione: ani Twoje słowa, ani historia. Tego nie da się cofnąć.',
    menu: 'Więcej', closeYes: 'Tak, zamknij rozmowę', cancel: 'Anuluj', sending: 'Wysyłanie…', waitingForQuestion: 'Czekam na kolejne pytanie…',
  },
  done: {
    button: 'Powiedziałem(-am) to', closingHelp: 'Odpowiedz na ostatnie pytanie albo naciśnij przycisk jeszcze raz, żeby zakończyć.',
    consent: 'Gdy obie strony to zaznaczą, druga osoba zobaczy całą Twoją rozmowę z tej rundy, a Ty jej. Do tego czasu możesz to cofnąć.',
    confirm: 'Tak, powiedziałem(-am) wszystko', waiting: 'Czekamy na drugą osobę.', undo: 'Chcę jeszcze coś dodać', cancel: 'Wróć do rozmowy',
  },
  reveal: {
    writing: 'Historia jest pisana…', failed: 'Nie udało się napisać historii. Odśwież stronę za kilka minut albo daj znać administratorowi.',
    shared: 'To, co wspólne', differing: 'Gdzie widzicie to inaczej', oneSided: 'Wspomniane tylko przez jedną osobę', feelings: 'Uczucia',
    you: 'Ty', them: 'Druga osoba', yourFeelings: 'Twoje uczucia', theirFeelings: 'Uczucia drugiej osoby', yourTranscript: 'Twoja rozmowa', theirTranscript: 'Rozmowa drugiej osoby',
    nextRound: 'Zacznij rundę 2', round: 'Runda {{n}}', topic: 'Temat', back: 'Wróć', transcripts: 'Rozmowy',
  },
  support: {
    title: 'Zatrzymujemy się tutaj', body: 'Mediacja jest w tym miejscu wstrzymana. To Ty decydujesz, czy zamknąć rozmowę. Nic nie zostanie ujawnione drugiej osobie.',
    violenceLine: '800 120 002 — Niebieska Linia, pomoc dla osób doznających przemocy domowej', close: 'Zamknij rozmowę',
  },
  paused: { body: 'Ta rozmowa jest wstrzymana. Nic nie musisz robić. Wróć tu później.' },
  closed: { body: 'Ta rozmowa została zamknięta.' },
  stats: {
    title: 'Statystyki', discussions: 'Rozmowy', rounds: 'Rundy', waiting: 'Oczekujące', active: 'Aktywne', closed: 'Zamknięte', revealing: 'Historia w trakcie',
    revealed: 'Ujawnione', blocked: 'Wstrzymane', storyFailures: 'Nieudane historie', aiTurnsToday: 'Odpowiedzi AI dzisiaj',
  },
  errors: { generic: 'Coś poszło nie tak. Odśwież stronę i spróbuj ponownie.' },
};
export type BetweenResources = typeof betweenPl;
