# APORIA: theme, navigation, translations and content admin

Plan: `docs/plans/2026-12-06-aporia-admin-theme.md`.

Date: 2026-12-06. This spec builds on `2026-12-05-aporia-alpha.md`, which is live on enki at cf8e508. Design approved in chat on 2026-12-06. The user's rulings:
- **Scope:** both spread positions and deck cards can be added and removed.
- **Removal:** archive only. Nothing is ever hard-deleted.
- **Main language:** one per app.
- **Theme:** follows the system by default.
- **Screens:** every screen is registered as a PNG so another agent can review them.

**Mobile-first** stays a global constraint:
- design at 375×812 first
- targets at least 44 px
- body text at least 16 px
- no horizontal scroll

## 1. Theme: light and dark

**Problem.** The platform header and the admin-link bar are light stone above a dark app. Legacy cards render white. The app pages use light Tailwind utilities that `aporia.css` repaints for the dark surface (the "re-mappings" block).

- **Tokens.** Six CSS variables on `.aporia-theme`, each with a dark and a light value:

  | Token | Dark | Light |
  |---|---|---|
  | `--aporia-bg` | `#292B28` | `#EAE6DC` |
  | `--aporia-ink` | `#EAE6DC` | `#292B28` |
  | `--aporia-muted` | ivory 75 % | ink 72 % |
  | `--aporia-line` | ivory 20 % | ink 20 % |
  | `--aporia-accent` | `#9E4C3B` | `#9E4C3B` |
  | `--aporia-card` | dark surface for panels and card backs | `#F5F2EB`, with a 1 px `--aporia-line` edge |

  The alert colour is derived per mode and must keep AA contrast.
- **Tailwind.** These colours map to the tokens. The 15 aporia web files replace `stone`, `white`, `amber` and `red` utilities with them, and the re-mapping block in `aporia.css` is deleted.
- **Contrast.** Every text/background pair meets WCAG AA (4.5:1) in both modes. A unit test computes this from the token values.
- **Mode.**
  - A pure `resolveTheme(stored, systemPrefersDark)` returns `'light'` or `'dark'`.
  - The stored choice (`auto` | `light` | `dark`) lives in `localStorage` under `cortex.theme`. The default is `auto`, which follows `prefers-color-scheme` and reacts when the system setting changes.
  - A segmented switch **Auto · Jasny · Ciemny** sits next to PL/EN. Each part is ≥44 px, with `aria-pressed`. It shows only on app pages.
  - **Header** (user rulings 2026-12-06). It is one row, one ≥44 px button high.
    - **Left:** on app routes, the app logo (its `icon.svg`, about 28 px, drawn in the text colour so it follows light and dark) and the app name, together one link to the app home.
    - **Right**, on app routes when signed in:
      1. **Nowa sesja**, the primary button
      2. **Dziennik** as a history icon only. It has `aria-label` and `title` set to "Dziennik" and is ≥44 px.
    - **Menu button**, rightmost:
      - **Label:** the user's name for an account, **Gość** for a guest (an anonymous phrase holder), **Menu** when signed out. Below `sm` it is a person icon with that text as its accessible name.
      - **Panel:**
        1. **Administracja**, only for the app admin or superadmin on an app route
        2. **Język** (PL/EN)
        3. **Motyw** (Auto · Jasny · Ciemny, app pages only)
        4. **Wyloguj** (signed in only; a guest still gets the keep-your-phrase confirmation)
- **Chrome.** On app routes, the platform wraps the header and the app in the app's theme class, taken from the web app manifest (`themeClass`). The header uses the tokens there. The catalogue, login and admin pages keep the neutral platform look (alpha spec §2).
- **Cards.**
  - Arcana: in dark mode an ivory face (`#EAE6DC`) with ink text and accent labels (ruling R-T10d). In light mode the face is the card surface (`#F5F2EB`) with a 1 px line edge, because an ivory face would vanish on the ivory page.
  - Axioms: accent background with ivory text in both modes.
  - Legacy (retired) cards render in the same atlas palette as arcana.

## 2. Navigation

- **App nav.** It lives in the header (§1 Header): the app name, **Nowa sesja**, the **Dziennik** icon, and **Administracja** in the menu. It replaces the separate admin-link bar, the per-page "Strona główna / Dziennik" links and the in-page nav row. At 375 px the whole header fits on one line at ≥44 px.
- **Home.** "Z czym dzisiaj przychodzisz?" becomes the heading above a **Nowa sesja** button. Admins and the superadmin start sessions like any member; no invite link is needed. That already works on the server; only the entry point was unclear.
- **Admin nav.**
  - A **← Wróć do aplikacji** link.
  - Below 768 px the 9 tabs become one labelled `<select>` ("Sekcja"); from 768 px they stay a tab row.
  - The current section is marked with `aria-current="page"`.
- **Multi-card spread layout** (user ruling 2026-12-06). This applies to every spread with 2 or more positions.
  - **Desktop (md and up):** the cards lie side by side in one row, up to 5 per row, then wrapping.
    - Each card shows its back with "Odkryj" until revealed, then a compact face: the signature, symbol, keyword and position number.
    - Clicking a card reveals it if it is face down and selects it.
    - The selected card's full text and controls (insight, "Nie pasuje", move) open in one panel under the row.
    - The first revealed card is selected automatically.
  - **Phone (below md):** cards stack vertically, each with its full text and controls under it.
  - **Single-card spreads** keep today's layout.
- **Admin labels.** Admin form labels, now English in the Polish UI ("Name", "Purpose", "Label 1"), come from the locale files.

## 2a. Wgląd Atlasu (user ruling 2026-12-06)

- **Entry point.** A **Wgląd Atlasu** button on each revealed card of an open session. It runs only when clicked.
- **What the AI receives:**
  - the safeguards and rules block, as in the dialog
  - the situation
  - this card only: its position label and meaning, plus the card's name, essence, potential, shadow, question and move
  - The user's insight and journal never reach the AI.
- **Instruction** (Polish, like the dialog modes):
  - Explain what the card may mean for this situation, as hypotheses.
  - Give 2–3 clues for how to read it.
  - End with 1–2 questions for self-insight.
  - No advice on what to do, no predictions, no esoteric claims, no diagnoses.
  - At most about 150 words.
  - A card marked "Nie pasuje" is accepted without argument.
- **Language.** The session's `content_locale`.
- **Safety.** The same crisis check as the dialog: the situation is classified. A crisis verdict closes the session as `crisis` and shows the crisis screen.
- **Storage.** It is saved on the session card, once. There is no regenerate: a second request answers 409 with the saved text. It shows in the session and in the journal entry.
- **Cost.** It counts against the user's daily AI calls and the app's monthly budget, but not against dialog turns.
- **Model** (user ruling 2026-12-06). Its own AI task, `insight`, on the regular tier (`gpt-6.2-sol` by default), so it can be switched in Admin → AI apart from the dialog, which stays on `reading` (reasoning tier).
- **Dialog.** The dialog's card lines include the saved reading, marked as Atlas's own earlier reading.
- **Concurrency.** One request at a time per card; a parallel second request answers `busy`.

## 3. Translations: one item, one main language

- **Main language.**
  - Settings gains **Język główny**, default `pl`, chosen from the platform UI locales (`pl`, `en`).
  - It replaces the constant `CONTENT_LOCALE`.
  - The `settings` table stores numbers today, so the main language needs its own text storage.
- **Languages.** Translations are offered for the platform UI locales only. A new language means adding a UI locale file, which is code work and out of scope.
- **Storage.** Cards (`card_text`) and spreads (`spread_text`, `spread_position`) are already keyed by locale. Rules gain a `rule_text (rule_id, locale, title, body)` table. A migration moves today's rows into it as the main language.
- **Editor.** Each card, spread and rule has one editor showing the main-language text.
  - A **Tłumaczenie** picker lists the other languages, each with its state: complete / partial / missing.
  - Picking one shows the translation form. The main-language text is shown read-only above each field, so the layout works at 375.
  - Saving a translation never changes the main text.
- **Fallback.** A field with no translation shows the main-language text. The existing notice ("The deck is available in Polish only…") shows only when the user's UI locale lacks a complete translation, and it names the main language.
- **Session language.**
  - At creation, a session stores `content_locale`: the user's UI locale when the drawn cards and the spread are complete in it, otherwise the main language.
  - The dialog tells the AI to reply in `content_locale`.
  - Rules and the persona stay in the main language.
  - The safety check is unchanged.
- **Existing sessions.** They get `content_locale = 'pl'`.

## 4. Adding and archiving content

**Archive only.** Nothing is hard-deleted; every archived item can be restored. An archived item:
- never reaches new sessions, the AI or the home page
- still renders in past journals

| Item | Add | Archive / restore | Notes |
|---|---|---|---|
| Rule (principle, manifest entry) | Title and body in the main language | Yes | Reorder with up/down buttons (keyboard and 44 px). Safeguards stay hardcoded and read-only. |
| Spread | Name, purpose and positions; starts as `draft` | Yes (`archived` status) | Publishing needs at least one active position. |
| Spread position | Label and meaning, up to 10 active per spread | Yes | Positions get a stable id, so past sessions keep their labels. New sessions draw one card per active position. |
| Card | Arcanum (number 1–99, unique) or axiom; keyword, tension, essence, potential, shadow, question, move, author notes | Yes (the `retired` status is renamed in the UI as archived) | Restore reverses the alpha rule that retired cards stay retired (58c9255). |

- **Card symbols.** A new card either has no symbol (text-only face) or reuses one of the 25 existing symbols from a picker.
  - **Editing** (user ruling 2026-12-06). The card editor shows the current symbol as a preview (or "Bez symbolu"). It offers the same picker, so the symbol can be changed or removed on any card, legacy cards included. The change saves with the card and records its author.
  - **Later, a separate Trello task:** an LLM proposes 3 SVG symbols from the card's text, and the admin picks one.
  - **Risk note:** SVG upload is out of scope, because an uploaded SVG can carry script.
- **Validation.** All inputs are validated at the route (lengths, required fields, the number range), with actionable Polish errors.
- **Admin only.** All writes need the app admin role. Every change records its author with the name snapshot used by rules (cleared when the author is deleted).

## 5. Screen registry

- `pnpm screens` builds the app and starts the host on a fresh temporary data directory. It seeds through the real paths (the superadmin CLI, the admin API, the join link) and captures every screen as a PNG.
- **What is captured:** each screen at 375×812 and 1280×800. App screens are captured in light and dark mode; admin screens in the neutral look.
- **States:**
  - signed out
  - member
  - app admin
  - empty journal
  - session before and after reveal
  - dialog with replies
  - each admin tab, including an open translation and an archived item
- **AI.** Dialog replies come from a scripted fake model. It is enabled by `CORTEX_AI_FAKE=1`, and the host refuses to start with it when `NODE_ENV=production`.
  - **Risk note:** a test-only switch in the host. It is guarded and logged at start-up.
- **Output.** Everything goes to `.superpowers/screens/<date>/` (git-ignored). `index.md` has one row per PNG: id, route, role, state, mode, viewport and file. Another agent reviews from that index.
- **Dependency.** This adds `playwright` as a root dev dependency.
  - Licence Apache-2.0; maintained by Microsoft with frequent releases.
  - The package is about 10 MB, and Chromium is downloaded separately (about 150 MB).

## 6. Order

1. Theme and navigation
2. Translations
3. Content admin
4. Screen registry run and review

Each step is deployable on its own. Push and deploy need a fresh yes each time.

## 7. Out of scope

- New UI languages
- SVG upload
- A theme for the platform catalogue and admin
- Print-ready card art
- Translating the persona and rules per language
