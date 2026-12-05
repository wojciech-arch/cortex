export const commonPl = {
  nav: { catalogue: 'Aplikacje', admin: 'Administracja', signOut: 'Wyloguj', language: 'Język' },
  auth: {
    title: 'Logowanie administratora', email: 'E-mail', password: 'Hasło', submit: 'Zaloguj',
    failed: 'Nieprawidłowy e-mail lub hasło.', noAccess: 'Potrzebujesz linku zaproszenia, aby wejść do aplikacji.',
    haveAccount: 'Mam konto administratora',
  },
  phrase: {
    welcomeTitle: 'Twój dziennik', yourPhrase: 'Oto Twoja fraza. To jedyny klucz do Twojego dziennika.',
    lostWarning: 'Nie przechowujemy jej. Jeśli ją zgubisz, dziennika nie da się odzyskać.',
    confirmLabel: 'Wpisz ostatnie słowo frazy, aby potwierdzić, że ją zapisałeś(-aś)', confirm: 'Zapisałem(-am) frazę',
    restoreTitle: 'Mam już dziennik', restoreLabel: 'Twoja fraza (5 słów)', restore: 'Otwórz dziennik',
    unknown: 'Żaden dziennik nie pasuje do tej frazy. Sprawdź słowa i ich kolejność.',
    tooMany: 'Zbyt wiele prób. Spróbuj ponownie za 15 minut.',
    linkInvalid: 'Ten link nie działa. Poproś osobę, która go wysłała, o nowy.',
  },
  errors: {
    generic: 'Coś poszło nie tak. Spróbuj ponownie.', appFailed: 'Ta aplikacja napotkała błąd. Pozostałe działają normalnie.',
    unavailable: 'Asystent jest chwilowo niedostępny. Spróbuj za chwilę.', budget: 'Limit AI tej aplikacji na ten miesiąc został wyczerpany.',
  },
  crisis: {
    title: 'Zatrzymajmy się na chwilę',
    body: 'To, co piszesz, brzmi poważnie. To ćwiczenie nie jest właściwym miejscem na to, co teraz przeżywasz — zasługujesz na rozmowę z człowiekiem.',
    pl116: '116 123 — Kryzysowy Telefon Zaufania dla dorosłych',
    pl800: '800 70 2222 — Centrum Wsparcia dla osób w kryzysie psychicznym (całodobowo)',
    emergency: '112 — jeśli grozi Ci bezpośrednie niebezpieczeństwo',
    abroad: 'Poza Polską: zadzwoń pod lokalny numer alarmowy.',
  },
  count: { cards_one: '{{count}} karta', cards_few: '{{count}} karty', cards_many: '{{count}} kart', cards_other: '{{count}} karty' },
  admin: {
    members: 'Członkowie', links: 'Linki', ai: 'AI', prompts: 'Prompty', save: 'Zapisz', cancel: 'Anuluj', delete: 'Usuń',
    anonymousCount: 'Anonimowi użytkownicy: {{count}}', createLink: 'Utwórz link', label: 'Etykieta', maxUses: 'Maks. użyć',
    expiresAt: 'Wygasa', unlimited: 'bez limitu', revoke: 'Unieważnij', copyOnce: 'Skopiuj link teraz — nie pokażemy go ponownie.',
    budget: 'Budżet miesięczny (USD)', spent: 'Wydano w tym miesiącu', model: 'Model', provider: 'Dostawca', override: 'Nadpisz',
    reset: 'Przywróć domyślny', versions: 'Wersje', active: 'aktywna', activate: 'Aktywuj', newVersion: 'Nowa wersja',
    testScenarios: 'Testuj na scenariuszach', role: 'Rola', addAccount: 'Dodaj konto',
  },
};
export type CommonResources = typeof commonPl;
