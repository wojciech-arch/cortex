# APORIA Theme, Navigation, Translations and Content Admin: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give APORIA one colour system with light and dark modes, one in-app navigation row, a main-language-plus-translations content model, and admin screens that add, archive and restore rules, spreads, positions and cards. A script then captures every screen as a PNG for review.

**Architecture:**
- **Theme:**
  - The platform owns the mode preference (`resolveTheme` and `useThemePreference` in `@cortex/platform-ui`) and the in-app chrome wrapper (`AppWeb.themeClass`).
  - APORIA owns the colour tokens in `aporia.css` and maps them into Tailwind.
- **Navigation:**
  - The platform exposes `useAppChrome()` (is the viewer an app admin).
  - APORIA renders the nav row, and the platform's separate admin bar goes away for apps that set `AppWeb.ownNav`.
- **Translations:**
  - A new `server/translations.ts` decides completeness per item and locale.
  - Rules move their text into `rule_text`.
  - Sessions store a `content_locale`.
- **Archive-only content admin:**
  - adds status columns: rules `active|archived`; spreads `draft|published|archived`
  - adds a `spread_slot` table so positions have stable indexes
  - reuses the card `retired` status as "archived"
- **Screens:** `pnpm screens` drives Playwright against a host on a temporary data directory, with a scripted fake model.

**Tech Stack:** TypeScript, Express 5, better-sqlite3, Better Auth, Vercel AI SDK 6, React 18, React Router 6, TanStack Query 5, Tailwind 3.4, Vitest, supertest, Testing Library, Playwright (new dev dependency), pnpm workspaces.

**Spec:** `docs/specs/2026-12-06-aporia-admin-theme.md` (approved 2026-12-06). `docs/specs/2026-12-05-aporia-alpha.md` still holds where this spec is silent.

## Global Constraints

- **Tooling:**
  - pnpm only, never npx.
  - Run a package's tests with `pnpm -F <package> test`, and everything with `pnpm -r test && pnpm -r typecheck && pnpm build`.
- **Code:**
  - TypeScript with no `any`; use `unknown` plus guards.
  - Validate every request body with zod at the route.
- **Process:**
  - TDD: write the failing test, watch it fail, then write the code.
  - Conventional commits, with no AI attribution and no Co-Authored-By. Commit locally per task. NEVER push or deploy.
- **Comments and errors:**
  - No obvious comments, and no TODO.
  - Error messages are actionable and carry a remediation hint. User-facing copy is Polish in `pl.ts` and English in `en.ts`.
- **Mobile-first:**
  - Design and test at 375×812 first.
  - Touch targets ≥44×44 px (`min-h-11`); body text ≥16 px (`text-base`); no horizontal scroll at 375 px.
- **Palette:**
  - Dark: background `#292B28`, ink `#EAE6DC`.
  - Light: background `#EAE6DC`, ink `#292B28`, card `#F5F2EB` with a 1 px line edge.
  - Accent `#9E4C3B` in both modes. Every text/background pair meets WCAG AA 4.5:1.
- **Theme switch:**
  - Labels: pl "Auto · Jasny · Ciemny", en "Auto · Light · Dark".
  - Stored in `localStorage` key `cortex.theme` as `auto|light|dark`; the default is `auto`.
- **Nav copy:**
  - "Nowa sesja", "Dziennik", "Administracja" (en "New session", "Journal", "Admin").
  - "← Wróć do aplikacji" (en "← Back to the app").
  - Admin section select label: "Sekcja" (en "Section").
- **Translation states:** "kompletne", "częściowe", "brak" (en "complete", "partial", "missing"). The main language setting label is "Język główny" (en "Main language").
- **Archive only:**
  - No route deletes a card, spread, position or rule.
  - "Archiwizuj" and "Przywróć" (en "Archive", "Restore") are the only removal controls.
  - An archived item never reaches new sessions, the AI or the home page, and always renders in past journals.
- **Safeguards stay hardcoded and read-only.** The platform safety check stays in front of every AI call.
- **AI language:** persona and rules stay in the main language. The reply language is the session's `content_locale`.
- **No SVG upload.** A card's `image_path` is null or one of the 25 files in `packages/apps/aporia/public/cards/`.
- **New dev dependency:** only `playwright` (root `devDependencies`, Apache-2.0). Note its licence and size in the commit body.
- **Fake model:** `CORTEX_AI_FAKE=1` enables the scripted fake model. The host refuses to start with it when `NODE_ENV=production`.
- **Never commit `docs/source/`.**

## Review Focus

1. **A past session whose card was archived, or whose spread position was archived,** still opens in the journal and the export with its original labels. Test: Task 7 "archived slot keeps journal label", Task 8 "archived card renders in journal".
2. **An English-UI user on a partly translated deck:** each missing field falls back to the main language, the notice shows, and the session's `content_locale` is the main language. Test: Task 4 "partial en falls back per field".
3. **Switching the main language to one in which published content is incomplete** is refused with 409, naming the first incomplete items. Test: Task 4.
4. **Archiving would leave nothing to draw**: the last active position of a spread, or the last published card. The archive is refused with an actionable 409, before any session can hit an empty draw. Test: Task 7, Task 8.
5. **`localStorage` throws** (Safari private mode, blocked storage): the theme falls back to `auto` without crashing the app. Test: Task 1.
6. **Two rules swap positions** while the `UNIQUE (kind, position)` constraint holds: a reorder never fails half-way. Test: Task 6 "move down swaps atomically".

---

### Task 1: Theme preference, switch and in-app chrome (spec §1)

**Files:**
- Create: `packages/platform/ui/src/theme.ts`
- Create: `packages/platform/ui/src/components/ThemeSwitch.tsx`
- Modify: `packages/platform/ui/src/types.ts` (`AppWeb` gains `themeClass?: string` and `ownNav?: boolean`)
- Modify: `packages/platform/ui/src/index.ts` (exports)
- Modify: `apps/web/src/App.tsx`
- Modify: `apps/web/src/pages/AppHost.tsx`
- Modify: `apps/web/src/Header.tsx`
- Modify: `packages/platform/i18n` common locales (`theme.label`, `theme.auto`, `theme.light`, `theme.dark`)
- Modify: `packages/apps/aporia/src/web/index.tsx`
- Test: `packages/platform/ui/test/theme.test.ts`, `apps/web/test/header.test.tsx`, `apps/web/test/app-host.test.tsx`

**Interfaces:**
- Produces:
  - `type ThemeChoice = 'auto' | 'light' | 'dark'`
  - `type ResolvedTheme = 'light' | 'dark'`
  - `resolveTheme(choice: ThemeChoice, systemPrefersDark: boolean): ResolvedTheme`
  - `readThemeChoice(storage: Pick<Storage,'getItem'> | null): ThemeChoice`
  - `useThemePreference(): { choice: ThemeChoice; resolved: ResolvedTheme; setChoice(c: ThemeChoice): void }`
  - `<ThemeSwitch />`
  - `ChromeThemeContext` with `useChromeTheme(): { themeClass: string | null; setThemeClass(c: string | null): void }`
- Produces for Task 3: `AppWeb.ownNav`.

**Steps:**
- [ ] **Step 1: Write failing tests.**
  - **`theme.test.ts`:**
    - `resolveTheme('auto', true) === 'dark'`, `resolveTheme('auto', false) === 'light'`, and explicit choices win.
    - `readThemeChoice` returns `'auto'` for `null` storage, an unknown value, or a storage whose `getItem` throws.
  - **`header.test.tsx`:**
    - With a chrome theme class set, the header shows a group named "Motyw" with three `aria-pressed` buttons.
    - Clicking "Ciemny" stores `dark` and sets `data-theme="dark"` on the chrome wrapper.
    - Without a theme class, no switch renders.
    - Every switch button has the `min-h-11` class.
  - **`app-host.test.tsx`:** loading an `AppWeb` with `themeClass: 'test-theme'` puts `test-theme` on the wrapper around the header and the app. Unmounting the app route removes it.
- [ ] **Step 2:** Run `pnpm -F @cortex/platform-ui test` and `pnpm -F @cortex/web test`. Expected: FAIL.
- [ ] **Step 3: Implement.**
  - `App.tsx` wraps `<Header/>` and `<Routes/>` in a `<div className={themeClass ?? undefined} data-theme={themeClass ? resolved : undefined}>` inside a `ChromeThemeContext` provider.
  - `AppHost` calls `setThemeClass(mod.default.themeClass ?? null)` after the module loads, and `setThemeClass(null)` on unmount.
  - `useThemePreference` listens to `matchMedia('(prefers-color-scheme: dark)')` change events and wraps the `localStorage` write in try/catch.
  - APORIA sets `themeClass: 'aporia-theme'`, and the `AporiaTheme` wrapper becomes a plain `<Outlet/>` route element.
- [ ] **Step 4:** Run both packages' tests. Expected: PASS.
- [ ] **Step 5:** `git commit -m "feat(ui): light and dark theme preference with an in-app chrome wrapper"`

### Task 2: APORIA colour tokens and restyled pages (spec §1)

**Files:**
- Modify: `packages/apps/aporia/src/web/aporia.css`:
  - tokens per mode under `.aporia-theme[data-theme='dark']` and `.aporia-theme[data-theme='light']`, with dark also as the `.aporia-theme` default
  - delete the re-mapping block
  - the header inside `.aporia-theme` uses the tokens
- Modify: the Tailwind config used by the web build (find it with `ls apps/web/tailwind.config.*`). Add colours `ap-bg`, `ap-ink`, `ap-muted`, `ap-line`, `ap-accent`, `ap-card` and `ap-alert` as `var(--aporia-…)`.
- Create: `packages/apps/aporia/src/web/tokens.ts`. It exports `TOKENS: Record<'dark'|'light', Record<TokenName, string>>` with resolved hex values; it is the single source used by the contrast test, and `aporia.css` must match it.
- Modify: all 15 files under `packages/apps/aporia/src/web` that use `stone`, `white`, `amber` or `red` utilities (`grep -rlE "(text|bg|border|ring)-(stone|white|amber|red)" packages/apps/aporia/src/web`).
- Modify: `components/CardView.tsx`. `LegacyCard` uses the arcana palette (`aporia-card` with `data-variant='arcana'` styling).
- Test:
  - `packages/apps/aporia/test/web/theme.test.tsx` (extend)
  - `test/web/tokens.test.ts` (create)
  - `test/web/card-view.test.tsx` (extend)

**Interfaces:**
- Consumes: `themeClass` and `data-theme` from Task 1.
- Produces: the Tailwind colour names `ap-*` that Tasks 3–8 use. No new `stone`/`white`/`amber`/`red` utility may appear in APORIA web files.

**Steps:**
- [ ] **Step 1: Write failing tests.**
  - **`tokens.test.ts`:**
    - For both modes, the WCAG contrast ratio is ≥4.5 for ink/bg, muted/bg, alert/bg, ink/card and accent-label/card, and for ivory text on the accent.
    - `aporia.css` declares exactly the hex values in `TOKENS` (parse the file text).
  - **`theme.test.tsx`:** no file in `src/web` matches `/\b(text|bg|border|ring)-(stone|white|amber|red)-?\d*/`. Read the files with `fs`, as a guard against regressions.
  - **`card-view.test.tsx`:** a legacy card (no `imagePath`) renders with `data-variant="arcana"` styling hooks, not `bg-stone-50`.
- [ ] **Step 2:** Run `pnpm -F @cortex/app-aporia test`. Expected: FAIL.
- [ ] **Step 3:** Implement the tokens and the Tailwind mapping, replace the utilities, and delete the re-mapping block.
- [ ] **Step 4:** Run the tests and `pnpm build`. Expected: PASS, and the build prints `apps included: aporia`.
- [ ] **Step 5:** `git commit -m "feat(aporia): colour tokens for light and dark mode and pages restyled on them"`

### Task 3: Navigation row, home CTA and admin navigation (spec §2)

**Files:**
- Modify: `packages/platform/ui`:
  - `AppChromeContext` and `useAppChrome(): { slug: string; isAdmin: boolean }` in `src/app-chrome.ts`
  - exports
- Modify: `apps/web/src/pages/AppHost.tsx`:
  - provides `AppChromeContext` with `isAppAdmin(role)`
  - renders the admin bar only when `!appWeb.ownNav`
- Modify: `apps/web/src/admin/AdminShell.tsx`:
  - a "← Wróć do aplikacji" link to `/${slug}`
  - below 768 px a labelled `<select>` ("Sekcja") that navigates; from 768 px the tab row (`hidden md:flex`)
  - tab links `min-h-11 text-base`
- Modify: `packages/apps/aporia/src/web/components/AppNav.tsx`. One `<nav>`:
  - the app name linking to `/aporia`
  - "Nowa sesja" (styled as the primary button, `min-h-11`) to `/aporia/start`
  - "Dziennik" to `/aporia/journal`
  - "Administracja" to `/aporia/admin`, only when `useAppChrome().isAdmin`
- Modify: every APORIA page that renders `AppNav` with a `links` prop. The prop goes away and each page renders `<AppNav />`.
- Modify: `pages/Home.tsx`. "Z czym dzisiaj przychodzisz?" is an `<h2>` above a "Nowa sesja" primary link.
- Modify: APORIA admin forms (`CardsAdmin.tsx`, `SpreadsAdmin.tsx`, `RulesAdmin.tsx`, `SettingsAdmin.tsx`). Every visible label comes from `pl.ts`/`en.ts`; no hard-coded English.
- Modify: `index.tsx` (`ownNav: true`).
- Test:
  - `apps/web/test/admin-shell.test.tsx`
  - `apps/web/test/app-host.test.tsx`
  - `packages/apps/aporia/test/web/home.test.tsx`
  - `test/web/app-nav.test.tsx` (create)
  - `test/web/locales.test.ts`

**Interfaces:**
- Consumes: `AppWeb.ownNav` from Task 1.
- Produces: `useAppChrome()`.

**Steps:**
- [ ] **Step 1: Write failing tests.**
  - **AppNav:**
    - A member sees "Nowa sesja" and "Dziennik" but not "Administracja"; an admin sees all three.
    - Each link has `min-h-11`.
  - **AppHost:** with `ownNav: true`, no separate "Administracja" bar renders.
  - **AdminShell:**
    - A "← Wróć do aplikacji" link points to `/aporia`.
    - The select lists every section, and choosing "Karty" navigates to `/aporia/admin/cards`.
    - The current tab has `aria-current="page"`.
  - **Home:** the "Nowa sesja" link points to `/aporia/start`, with the question as a heading.
  - **locales.test.ts:** every admin label key exists in both `pl` and `en`. Rendering `CardsAdmin` in `pl` shows no "Name"/"Purpose"/"Label" text.
- [ ] **Step 2:** Run the tests. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run `pnpm -r test`. Expected: PASS.
- [ ] **Step 5:** `git commit -m "feat(aporia): one navigation row with admin entry, home CTA and mobile admin sections"`

### Task 4: Main language, rule texts and the session content language (spec §3)

**Files:**
- Create: `packages/apps/aporia/src/server/migrations/0008_translations.ts`:
  - `CREATE TABLE settings_text (key TEXT PRIMARY KEY, value TEXT NOT NULL)`
  - `CREATE TABLE rule_text (rule_id TEXT NOT NULL REFERENCES rule(id) ON DELETE CASCADE, locale TEXT NOT NULL, title TEXT NOT NULL, body TEXT NOT NULL, PRIMARY KEY (rule_id, locale))`, filled from `rule` as `pl`
  - `rule` recreated without `title`/`body`, using the copy-and-recreate pattern of `0004_atlas.ts` with `defer_foreign_keys`
  - `ALTER TABLE session ADD COLUMN content_locale TEXT NOT NULL DEFAULT 'pl'`
- Register it in `migrations/index.ts`.
- Create: `packages/apps/aporia/src/server/translations.ts`.
- Modify:
  - `server/settings.ts`: `getMainLanguage(db): Locale` and `setMainLanguage(db, locale)`
  - `server/deck.ts`: remove `CONTENT_LOCALE`; fallback reads `getMainLanguage(db)` per field
  - `server/rules.ts`: read and write `rule_text`; the rules block uses the main language
  - `server/sessions.ts`: `createSession` stores `content_locale`
  - `server/dialog.ts`: `locale: session.content_locale`
  - `server/routes.ts`: home/start report `contentLanguage` and `fallback: boolean`
  - `server/admin-routes.ts`: `GET/PUT /settings` include `mainLanguage`
  - `web/components/ContentLanguageNotice.tsx`: names the main language
  - `web/admin/SettingsAdmin.tsx`: a "Język główny" select
- Test:
  - `test/schema.test.ts`
  - `test/translations.test.ts` (create)
  - `test/deck.test.ts`, `test/rules.test.ts`, `test/sessions.test.ts`, `test/dialog.test.ts`, `test/admin.test.ts`
  - `test/web/start.test.tsx`

**Interfaces:**
- Produces:
  - `type TranslationState = 'complete' | 'partial' | 'missing'`
  - `cardTranslationState(db, cardId: string, locale: Locale): TranslationState`. Required fields: `name` (keyword), `subtitle` (tension), `essence`, `question`. Arcana also need `potential`, `shadow` and `move`.
  - `spreadTranslationState(db, spreadId: number, locale): TranslationState`. Required: `name`, `purpose`, and label + meaning for every active slot.
  - `ruleTranslationState(db, ruleId: string, locale): TranslationState`. Required: `title`, `body`.
  - `getMainLanguage(db): Locale`
  - `setMainLanguage(db, locale): void`, which throws `TranslationError('main-incomplete', …)` listing up to 5 incomplete ids.
- Produces for Task 7: `spreadTranslationState` reads slots through `activeSlotIdx(db, spreadId): number[]`. Define it here over `0..card_count-1`; Task 7 replaces its body.

**Steps:**
- [ ] **Step 1: Write failing tests.**
  - **Migration:** on a database at 0007 with an edited rule, 0008 keeps its edited title and body as `pl` in `rule_text`, keeps `updated_by_name`, and gives old sessions `content_locale = 'pl'`.
  - **`translations.test.ts`:** complete / partial (one required field empty) / missing (no row) for a card, an axiom (with no potential, which is still complete), a spread and a rule.
  - **Partial en falls back per field:** a card with only `name` in `en` shows the `en` name and the `pl` essence to an en user.
  - **Session content language:**
    - An en user with an all-`pl` deck gets `content_locale = 'pl'`.
    - With the spread and drawn cards complete in `en`, it is `'en'`.
    - The dialog passes `locale` = `content_locale` to `ai.run`, asserted on the fake `AppAi`.
  - **Main language switch:** switching to `en` while any published card is missing in `en` throws 409 `main-incomplete` naming that card's id. Switching with everything complete succeeds and changes the fallback.
  - **Rules block:** the rules block uses `rule_text` in the main language, and `SAFEGUARDS_BLOCK` still opens the preamble.
  - **Start page:** the start page notice names "polski" and shows only when `fallback` is true.
- [ ] **Step 2:** Run the tests. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run `pnpm -r test && pnpm -r typecheck`. Expected: PASS.
- [ ] **Step 5:** `git commit -m "feat(aporia): main content language, rule translations and a per-session content language"`

### Task 5: Translation editor for cards, spreads and rules (spec §3)

**Files:**
- Create: `packages/apps/aporia/src/web/admin/TranslationPicker.tsx`. A `<select>` labelled "Tłumaczenie" listing the non-main locales, each with its state (kompletne / częściowe / brak), plus the main language as the first option ("główny").
- Create: `packages/apps/aporia/src/web/admin/FieldWithSource.tsx`. When editing a translation, it renders the main-language text read-only above the input (`<p class="text-ap-muted">`), then the input.
- Modify:
  - `server/admin.ts` and `server/admin-routes.ts`:
    - `GET /cards/:id`, `GET /spreads` and `GET /rules` return `mainLanguage` and `translations: Record<Locale, TranslationState>` per item
    - `PUT /cards/:id/texts/:locale` and `PUT /rules/:id/texts/:locale` (new); `PUT /spreads/:id/texts/:locale` (exists)
    - a save in the main language requires every required field (400 `main-required` naming the field); a save in another locale allows blanks (stored as empty, state partial)
  - `web/admin/CardsAdmin.tsx`, `SpreadsAdmin.tsx`, `RulesAdmin.tsx`: replace the side-by-side PL/EN forms with one form plus the picker
- Test:
  - `test/admin.test.ts`
  - `test/web/cards-admin.test.tsx`, `test/web/rules-admin.test.tsx`
  - `test/web/spreads-admin.test.tsx` (create)

**Interfaces:**
- Consumes: `TranslationState`, the `*TranslationState` functions and `getMainLanguage` from Task 4.
- Produces: `<TranslationPicker value locales main states onChange />` and `<FieldWithSource label source>{input}</FieldWithSource>`, reused by Tasks 6–8.

**Steps:**
- [ ] **Step 1: Write failing tests.**
  - **API:**
    - Saving an `en` translation never changes the `pl` row.
    - A `pl` save with an empty essence returns 400 `main-required`.
    - An `en` save with blanks returns 204 and the state is `partial`.
  - **UI (each of the three editors):**
    - Only one form renders.
    - The picker lists "EN — brak".
    - Picking EN shows the Polish text above each field and saves to `/texts/en`.
    - At 375 px the form has no two-column grid (assert there is no `md:grid-cols-2` above the field level).
- [ ] **Step 2:** Run the tests. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run the tests. Expected: PASS.
- [ ] **Step 5:** `git commit -m "feat(aporia): one editor per item with a main language and a translation picker"`

### Task 6: Rules: add, reorder, archive and restore (spec §4)

**Files:**
- Create: `packages/apps/aporia/src/server/migrations/0009_rule_status.ts`: `ALTER TABLE rule ADD COLUMN status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','archived'))`
- Modify:
  - `server/rules.ts`:
    - `createRule(db, {kind, title, body}, actor, now): Rule` (position = max + 1 within the kind; id `principle-<n>` / `manifest-<n>`, never reused)
    - `moveRule(db, id, direction: 'up'|'down', actor, now)`
    - `setRuleStatus(db, id, 'active'|'archived', actor, now)`
    - `listRules` returns `status`; `listManifest` and the rules block filter `active`
  - `server/admin-routes.ts`: `POST /rules`, `POST /rules/:id/move`, `POST /rules/:id/status`, each validated with zod
  - `web/admin/RulesAdmin.tsx`:
    - a "Dodaj zasadę" / "Dodaj punkt manifestu" form
    - up/down buttons, each ≥44 px with `aria-label` "Przesuń wyżej" / "Przesuń niżej"
    - archived rules in a collapsed "Zarchiwizowane" list with "Przywróć"
- Test: `test/rules.test.ts`, `test/admin.test.ts`, `test/web/rules-admin.test.tsx`

**Interfaces:**
- Consumes: `rule_text`, from Task 4.
- Produces: rule `status`.

**Steps:**
- [ ] **Step 1: Write failing tests.**
  - `createRule` appends to the end.
  - **Move down swaps atomically:** use an immediate transaction and a temporary negative position, so `UNIQUE (kind, position)` never fails mid-swap. Moving the last rule down is a no-op 409 `edge` with copy "To już ostatnia pozycja."
  - An archived principle is absent from `loadRulesBlock` output and an archived manifest entry is absent from `GET /manifest`. Restoring brings it back.
  - An app member gets 403 on every new route.
  - The UI shows "Zarchiwizowane (1)" after an archive.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run the tests. Expected: PASS.
- [ ] **Step 5:** `git commit -m "feat(aporia): add, reorder, archive and restore rules"`

### Task 7: Spreads and positions: add, archive and restore (spec §4)

**Files:**
- Create: `packages/apps/aporia/src/server/migrations/0010_spread_slots.ts`:
  - `CREATE TABLE spread_slot (spread_id INTEGER NOT NULL REFERENCES spread(id), idx INTEGER NOT NULL, status TEXT NOT NULL CHECK (status IN ('active','archived')), PRIMARY KEY (spread_id, idx))`, backfilled with `0..card_count-1` as active
  - `spread` recreated (copy-and-recreate) so `status` allows `'archived'`, and gains `updated_at`, `updated_by` and `updated_by_name`
- Modify:
  - `server/deck.ts`:
    - `activeSlotIdx` reads `spread_slot`
    - `spreadView` lists active slots only
    - a past session's position label resolves by `idx` regardless of status
  - `server/sessions.ts`: `createSession` draws one card per active slot and stores `position_idx = slot.idx`
  - `server/admin.ts`:
    - `createSpread(db, {name, purpose, positions: [{label, meaning}]}, actor, now)`: status draft; slug from the name, transliterating Polish letters, with `-2`, `-3` on collision
    - `addSlot(db, spreadId, {label, meaning})`
    - `setSlotStatus(db, spreadId, idx, status)`
    - `setSpreadStatus` accepts `'archived'`
    - `card_count` is recomputed from active slots in the same transaction
    - every spread write records the author's id and name snapshot, and `sessions.ts` `deleteUserData` clears them
  - `server/admin-routes.ts`: `POST /spreads`, `POST /spreads/:id/slots`, `POST /spreads/:id/slots/:idx/status`
  - `web/admin/SpreadsAdmin.tsx`: "Dodaj rozkład", "Dodaj pozycję", per-position "Archiwizuj"/"Przywróć", spread "Archiwizuj"/"Przywróć"
- Test:
  - `test/schema.test.ts`, `test/deck.test.ts`, `test/sessions.test.ts`, `test/admin.test.ts`
  - `test/web/spreads-admin.test.tsx`

**Interfaces:**
- Consumes: `activeSlotIdx` (Task 4 stub, replaced here).
- Produces: `spread_slot`.

**Steps:**
- [ ] **Step 1: Write failing tests.**
  - **Archived slot keeps journal label:** after archiving slot 1 of a used 3-position spread, the old session's journal still shows slot 1's label. A new session draws 2 cards at idx 0 and 2.
  - Archiving the last active slot returns 409 `last-slot`: "Rozkład potrzebuje co najmniej jednej pozycji. Dodaj nową, zanim zarchiwizujesz tę."
  - Adding an 11th active slot returns 400 `too-many-slots`.
  - Publishing a spread with an incomplete main-language slot returns 409 `main-incomplete`.
  - An archived spread is absent from the start page list and returns 409 `spread-unavailable` on `POST /sessions`.
  - The slug for "Ślepy punkt" is `slepy-punkt`.
  - After `deleteUserData` for the author, the spread's author fields are null.
  - A migration test runs on a 0009 database with sessions.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run `pnpm -r test`. Expected: PASS.
- [ ] **Step 5:** `git commit -m "feat(aporia): add spreads and positions, archive and restore them"`

### Task 8: Cards: add, archive and restore, with a symbol picker (spec §4)

**Files:**
- Modify:
  - `server/admin.ts`:
    - `createCard(db, {group: 'arcana'|'axiom', number: number|null, texts (main language), imageId: string|null}, actor, now)`. Arcana need a number from 1 to 99 that no other card in the group has (409 `number-taken`); the id is `arcana-NN` (two digits). An axiom's id is `axiom-<slug>`.
    - `setCardStatus` allows `published ↔ retired` and `draft → published`, removing the 58c9255 guard. `retired` is shown as "Zarchiwizowana" / "Archived".
    - Archiving the last published card returns 409 `last-card`.
    - Every card write records `updated_by` and `updated_by_name`. These columns come from a new migration `0011_card_author.ts`, and `deleteUserData` clears them, as it does for rules and spreads.
  - `server/admin-routes.ts`:
    - `POST /cards`
    - `GET /cards/symbols` returns the 25 allowed symbols as `{id, path}`, built from `ATLAS_CARDS` ids; `imageId` is validated against this list
  - `web/admin/CardsAdmin.tsx`:
    - "Dodaj kartę" with a group select, a number input (arcana only), the fields in the main language, and a symbol picker
    - The symbol picker is a grid of 44 px buttons with `aria-pressed`, plus "Bez symbolu".
    - Archived cards appear in a collapsed "Zarchiwizowane" list with "Przywróć".
- Test: `test/admin.test.ts`, `test/deck.test.ts`, `test/sessions.test.ts`, `test/web/cards-admin.test.tsx`

**Interfaces:**
- Consumes: `FieldWithSource` and `TranslationPicker` (Task 5), and `cardTranslationState` (Task 4).

**Steps:**
- [ ] **Step 1: Write failing tests.**
  - Creating arcana number 23 gives `arcana-23`, as a draft.
  - Number 1 returns 409 `number-taken`.
  - `imageId: '../x'` or an unknown id returns 400 `bad-symbol`.
  - **Archived card renders in journal:** a past session with an archived card still shows it, and the card is not drawable.
  - A restored card is drawable again.
  - Archiving the last published card returns 409 `last-card`.
  - The UI picker exposes 26 options (25 symbols + "Bez symbolu").
  - After `deleteUserData` for the author, the card's `updated_by` and `updated_by_name` are null.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run `pnpm -r test`. Expected: PASS.
- [ ] **Step 5:** `git commit -m "feat(aporia): add cards with an allowed symbol, archive and restore them"`

### Task 9: Fake model and the screen registry (spec §5)

**Files:**
- Create: `packages/platform/ai/src/fake-model.ts`. `createScriptedCallModel(): CallModel` answers:
  - safety-check requests with the "safe" verdict (read `safety.ts` for the exact request shape and expected reply)
  - every other request with a fixed Polish two-sentence reply ending in one question
- Modify: `apps/host/src/main.ts`:
  - `CORTEX_AI_FAKE=1` selects the fake model and logs `{"scope":"host","msg":"fake AI model enabled"}` at warn level
  - with `NODE_ENV=production` the host exits 1 with: "CORTEX_AI_FAKE=1 is for local screenshots only. Unset it to start in production."
  - Move the decision into a pure `pickCallModel(env)` so it can be tested.
- Create:
  - `scripts/screens/list.ts`: the registry, an exported array of `{ id, route, role: 'signed-out'|'member'|'app-admin'|'superadmin', state, setup?: string }`
  - `scripts/screens/run.ts`:
    - builds, creates a temp data dir, and writes random secrets
    - creates the superadmin through `apps/host/scripts/create-superadmin.ts` with a generated password piped on stdin
    - starts the host on a free port with `CORTEX_AI_FAKE=1`
    - seeds through the admin API and the join link (app admin, member, an archived rule, a translated card, a 3-position draft spread)
    - captures each entry at 375×812 and 1280×800, in light and dark for app routes (via `localStorage` `cortex.theme`)
    - writes `.superpowers/screens/<YYYY-MM-DD>/<id>-<viewport>-<mode>.png` and `index.md` (a table with id, route, role, state, mode, viewport and a file link)
    - stops the host and deletes the temp dir
- Modify: root `package.json`: `"screens": "tsx scripts/screens/run.ts"` and `playwright` in `devDependencies`.
- Test:
  - `scripts/test/screens-list.test.ts`: every route path in APORIA `appWeb.routes`, every APORIA admin route and every platform admin tab appears at least once in `list.ts`; ids are unique.
  - `apps/host/test/pick-call-model.test.ts`
  - `packages/platform/ai/test/fake-model.test.ts`

**Steps:**
- [ ] **Step 1: Write failing tests.**
  - `pickCallModel({CORTEX_AI_FAKE:'1', NODE_ENV:'production'})` throws the message above. With `NODE_ENV:'development'` it returns the fake.
  - The fake answers a safety request as safe.
  - The registry completeness test.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement, then run `pnpm install` and `pnpm exec playwright install chromium`.
- [ ] **Step 4:**
  - Run `pnpm -r test`. Expected: PASS.
  - Run `pnpm screens`. Expected: it ends with `screens: <N> png written to .superpowers/screens/<date>/index.md` and N ≥ 60. Open three PNGs to confirm they are not blank or error pages.
- [ ] **Step 5:** `git commit -m "feat(tools): scripted fake model and pnpm screens registry"` (commit body: `playwright` Apache-2.0, about 10 MB, plus Chromium about 150 MB downloaded separately).

### Task 10: Docs and a screen review

**Files:**
- Modify:
  - `README.md`: `pnpm screens`, `CORTEX_AI_FAKE`, theme and translations in one short section each
  - `docs/specs/2026-12-06-aporia-admin-theme.md`: pointer to this plan
- Create: `docs/releases/2026-12-06-aporia-admin-theme.md` in Polish, covering what changed for users and for admins

**Steps:**
- [ ] **Step 1:** Run `pnpm screens` on the final head.
- [ ] **Step 2:** Dispatch one read-only reviewer over `.superpowers/screens/<date>/index.md`. It checks each PNG against the Global Constraints: palette unity, light/dark legibility, ≥44 px targets, no horizontal scroll at 375, Polish-only copy in the pl UI, and no archived item visible to members. It writes findings to `.superpowers/screens/<date>/review.md`.
- [ ] **Step 3:** Fix Critical and Important findings in one dispatch, then re-run `pnpm screens`.
- [ ] **Step 4:** Write the docs.
- [ ] **Step 5:** `git commit -m "docs: theme, translations, content admin and the screen registry"`

### Task 11: Spread board, a horizontal deck on desktop (spec §2, user ruling 2026-12-06)

**Files:**
- Create: `packages/apps/aporia/src/web/components/SpreadBoard.tsx`. It renders the positions of a session with 2 or more cards.
  - **Below `md`:** a vertical `<ol>`. Each item holds the position heading, the `RevealCard` and the card's detail, as today.
  - **From `md`:** a `<div role="group">` grid of compact cards, `md:grid-cols-[repeat(min(N,5),minmax(0,1fr))]`. Each grid cell is a `<button>`:
    - face down: the "Odkryj" back
    - revealed: a compact face with `A P O R I A`, the symbol and the keyword
    - it carries `aria-pressed` when selected and `aria-describedby` for the position heading, at ≥44 px
  - Below the grid, one detail panel (`aria-live="polite"`) for the selected card. It contains the full `CardView`, "Nie pasuje", the insight field and the move.
- Create: `packages/apps/aporia/src/web/components/CardDetail.tsx`. Extract the revealed-card controls from `SessionPage.tsx` `CardItem`, so the phone list and the desktop panel share them.
- Modify:
  - `packages/apps/aporia/src/web/pages/SessionPage.tsx`: use `SpreadBoard` when `cards.length >= 2`; keep today's single-card layout otherwise.
  - The page container widens on desktop only for the board (`md:max-w-5xl`); the text panel stays at reading width (`max-w-2xl`).
- Test: `packages/apps/aporia/test/web/spread-board.test.tsx` (create) and `test/web/session-page.test.tsx`.

**Steps:**
- [ ] **Step 1: Write failing tests.**
  - **Phone markup:** with 3 cards the phone `<ol>` has 3 items. Assert it has `md:hidden`, and that the grid has `hidden md:grid`.
  - **Grid cell:** clicking a face-down grid card calls reveal once and selects it (`aria-pressed="true"`). The panel then shows that card's keyword and the "Nie pasuje" button.
  - **Panel follows the selection:** clicking a second revealed card moves the panel to it.
  - **Default selection:** on load with one card already revealed, that card is selected.
  - **10 positions:** the grid caps at 5 columns.
  - **Single card:** a single-card session renders no board.
  - **Shared state:** insight, "Nie pasuje" and move work from the panel exactly as from the phone list (the same `CardDetail`).
- [ ] **Step 2:** Run `pnpm -F @cortex/app-aporia test`. Expected: FAIL.
- [ ] **Step 3:** Implement. Use only `ap-*` colours; the no-light-utility guard applies.
- [ ] **Step 4:** Run `pnpm -r test && pnpm -r typecheck && pnpm build`. Expected: PASS.
- [ ] **Step 5:** `git commit -m "feat(aporia): spread board with a horizontal deck on desktop and a stacked list on phones"`

### Task 12: Header with the app nav and an account menu (spec §1 Header, §2 App nav, user rulings 2026-12-06)

**Interfaces:**
- **`packages/platform/ui/src/types.ts`:** `AppWeb` gains `brand?: string` (the app name shown in the header) and `HeaderActions?: ComponentType`. `HeaderActions` holds the app's own header links and is rendered by the header only on that app's routes when signed in.
- **`packages/platform/ui/src/theme.ts`:** the chrome context (`ChromeThemeContext`, `useChromeTheme`) gains `headerApp: HeaderApp | null` and `setHeaderApp`, where `interface HeaderApp { slug: string; isAdmin: boolean; brand?: string; Actions?: ComponentType }`.
  - `AppRoutes` in `apps/web/src/pages/AppHost.tsx` sets it in the same effect that sets `themeClass` and clears it on unmount, so neutral pages get no app header.
  - `App.tsx` keeps the state next to `themeClass`.

**Files:**
- Create: `apps/web/src/HeaderMenu.tsx`.
  - **Trigger:** a disclosure button, not an ARIA `menu`, because the panel holds groups of toggle buttons. It carries `aria-expanded` and `aria-controls`, at ≥44 px. Its text:
    - `me.name` for an account, truncated with an ellipsis and `max-w-[10rem]`
    - `t('nav.guest')` for a guest (`me.isAnonymous`)
    - `t('nav.menu')` when signed out
  - **Trigger below `sm`:** an inline person-icon SVG (`aria-hidden`), with that text as `aria-label`. The visible text appears from `sm` (`hidden sm:inline`).
  - **Panel:** right-aligned (`absolute right-0`) and `w-72 max-w-[calc(100vw-2rem)]`. It contains, in order:
    1. an **Administracja** link (common `nav.admin`) to `/${headerApp.slug}/admin`, only when `headerApp?.isAdmin`
    2. the language group (the existing PL/EN `aria-pressed` buttons, labelled `nav.language`)
    3. `ThemeSwitch`, only when `themeClass` is set
    4. sign-out, only when signed in, with the existing guest confirmation (`nav.signOutConfirm` / `nav.signOutAnyway` / `nav.stay`)
  - **Behaviour:**
    - Picking a language or theme keeps the panel open.
    - Following Administracja closes it.
    - Escape closes it and focuses the trigger.
    - A pointer-down outside closes it.
    - After sign-out it closes.
  - **Colours:** `--chrome-*` variables with the current neutral fallbacks (R-P1). The panel uses `var(--chrome-bg,#fafaf9)` with a `--chrome-line` border.
- Modify `apps/web/src/Header.tsx`: one row, `flex items-center gap-2`.
  - **Left:** when `headerApp?.brand`, a link to `/${slug}` (≥44 px) holding:
    - the app logo: an `aria-hidden` `<span>` of `h-7 w-7 bg-current`, with a CSS mask of `/apps/${slug}/icon.svg` (`[mask:url(...)_center/contain_no-repeat]`, set inline as `style={{ maskImage, WebkitMaskImage }}` if the arbitrary value fails to build). The mask makes it follow the text colour in light and dark, which an `<img>` of a `currentColor` SVG would not.
    - the brand text (`font-medium tracking-wide`)
  - **Then:** `ml-auto`, `<headerApp.Actions />` (when signed in), then `HeaderMenu`.
  - **Below:** the sign-out error alert.
- Modify `apps/web/src/pages/AppHost.tsx`: delete `AdminBar` (the menu replaces it for every app) and its `ownNav` check, and remove `ownNav` from `AppWeb` if nothing else reads it.
- Create `packages/apps/aporia/src/web/components/HeaderActions.tsx`. It renders, in order:
  1. a **Nowa sesja** `Link` to `/aporia/start` (`primaryLinkClass`)
  2. a **Dziennik** `Link` to `/aporia/journal`: an inline history-icon SVG (a clock with a counter-clockwise arrow, `aria-hidden`, 24 px), with `aria-label` and `title` set to `t('nav.journal')`, at `min-h-11 min-w-11`
  - Both set `aria-current="page"` on their own route.
- Modify `packages/apps/aporia/src/web/index.tsx` (the `AppWeb` export): add `brand: 'APORIA'` and `HeaderActions`.
- Delete `packages/apps/aporia/src/web/components/AppNav.tsx`, and remove `<AppNav />` from `Home.tsx`, `SessionPage.tsx`, `Start.tsx`, `Journal.tsx`, `JournalEntry.tsx` and `SignedOut.tsx`.
  - Keep `linkClass` and `primaryLinkClass`: move them to `components/linkClasses.ts`.
- Modify `packages/platform/i18n/src/resources/pl.ts` and `packages/platform/i18n/src/resources/en.ts`: add `nav.menu` ("Menu"/"Menu") and `nav.guest` ("Gość"/"Guest").
- Test:
  - `apps/web/test/header.test.tsx` (update)
  - `apps/web/test/app-host.test.tsx` (update: no AdminBar)
  - `packages/apps/aporia/test/web/app-nav.test.tsx`: rename it to `header-actions.test.tsx` and update it
  - the aporia page tests that asserted the nav row

**Steps:**
- [ ] **Step 1: Write failing tests.**
  - **Header, collapsed:** no PL/EN or theme buttons until the trigger is clicked, and the trigger has `aria-expanded="false"`.
  - **Header, labels:** an account shows its name, a guest shows "Gość", signed out shows "Menu". Below `sm` the accessible name is the same.
  - **Header, open:**
    - `aria-expanded="true"`
    - the language group has `aria-pressed`
    - the theme group shows on an app route and is absent on `/`
    - Administracja shows on an app route for an admin, and is absent for a member and on `/`
  - **Header, language:** picking EN switches the language and the panel stays open.
  - **Header, Escape:** it closes the panel and focuses the trigger.
  - **Header, sign-out:** an account signs out straight from the panel. A guest gets the confirmation, and "Zostań" keeps them signed in.
  - **Header, app:** on an app route when signed in, the brand link (logo span plus "APORIA") goes home, the logo span is `aria-hidden` with a mask of `/apps/aporia/icon.svg`, and `HeaderActions` renders. Signed out, there are no actions.
  - **AppHost:** no separate admin bar is rendered for an admin.
  - **HeaderActions:**
    - Nowa sesja links to `/aporia/start`.
    - The Dziennik link's accessible name is "Dziennik", it has no visible text, and it links to `/aporia/journal`.
    - `aria-current="page"` is set on the current route.
  - **Aporia pages:** they no longer render a `nav` landmark of their own.
- [ ] **Step 2:** Run `pnpm -F @cortex/web test && pnpm -F @cortex/app-aporia test`. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run `pnpm -r test && pnpm -r typecheck && pnpm build`. Expected: PASS.
- [ ] **Step 5:** `git commit -m "feat(web): header with the app nav and an account menu"`

### Task 13: Show and change a card's symbol in the editor (spec §4 Card symbols, user ruling 2026-12-06)

**Interfaces:**
- Consumes:
  - `listCardSymbols()` and the `bad-symbol` code from `createCard` (Task 8)
  - `SymbolPicker({ symbols, value, onChange })`
  - `AdminCard.imagePath`
- Produces: `saveCard(db, { id, group, number, texts, imageId? }, actor, now)`.
  - `imageId: undefined` leaves the image as it is.
  - `null` clears it.
  - A string must be an allowed symbol id, otherwise it throws the same `bad-symbol` admin error as `createCard`.

**Files:**
- Modify `packages/apps/aporia/src/server/admin.ts`:
  - `saveCard` takes the optional `imageId` and resolves it through `listCardSymbols()`, exactly as `createCard` does.
  - It writes `image_path` and the author fields in the same transaction.
- Modify `packages/apps/aporia/src/server/admin-routes.ts`: the `PUT /cards/:id` body gains `imageId: z.string().max(64).nullable().optional()`.
- Modify `packages/apps/aporia/src/web/admin/CardsAdmin.tsx`: the card editor, main-language view only, gets a **Symbol** block above the text fields.
  - **Preview:** the current image at `h-24 w-24`, with `alt` set to the symbol id, or the `admin.card.noSymbol` text when there is none.
  - **Picker:** `SymbolPicker`. The chosen value is sent as `imageId` on save, and only when it changed.
  - **Translations:** the translation view shows the preview read-only.
- Modify `packages/apps/aporia/src/web/api.ts`: `saveCard` sends `imageId` when given.
- Modify `packages/apps/aporia/src/web/admin/SymbolPicker.tsx`: `aria-label` becomes `t('admin.card.symbolN', { id })` instead of the raw id (a T8 deferred minor). Add the key to `pl.ts` ("Symbol {{id}}") and `en.ts` ("Symbol {{id}}").
- Test:
  - `packages/apps/aporia/test/admin.test.ts` (or the existing admin cards test file)
  - `packages/apps/aporia/test/web/cards-admin.test.tsx`

**Steps:**
- [ ] **Step 1: Write failing tests.**
  - **Server:**
    - `saveCard` with an allowed `imageId` sets `imagePath` to `/apps/aporia/cards/<id>.svg` and records the author.
    - `imageId: null` clears it.
    - Omitting it keeps the image.
    - An unknown id throws `bad-symbol`, and the route answers 400 `bad-symbol`.
    - A legacy (retired) card can change its symbol.
  - **Web:**
    - The editor shows the current symbol preview (`img` with `alt` set to the id), or "Bez symbolu".
    - Picking another symbol and saving sends `imageId`, and the preview updates.
    - "Bez symbolu" sends `imageId: null`.
    - Saving without touching the picker sends no `imageId`.
    - The translation view shows the preview but no picker.
- [ ] **Step 2:** Run `pnpm -F @cortex/app-aporia test`. Expected: FAIL.
- [ ] **Step 3:** Implement. Admin screens stay neutral stone (R-P2).
- [ ] **Step 4:** Run `pnpm -r test && pnpm -r typecheck && pnpm build`. Expected: PASS.
- [ ] **Step 5:** `git commit -m "feat(aporia): show and change a card's symbol in the editor"`

### Task 14: Wgląd Atlasu (spec §2a, user ruling 2026-12-06)

**Interfaces:**
- **Consumes:**
  - `ai.run('reading', { userId, locale, preamble, system, messages, safetyText, promptKey, maxOutputTokens })` from `@cortex/platform-ai`
  - `SAFEGUARDS_BLOCK`, `loadRulesBlock(db)`, `getSessionDetail(db, userId, sessionId, 'content')`, `closeSession(..., 'crisis')`, `SessionError`
  - `CardView` from `deck.ts`
- **Produces:**
  - `buildAtlasInsightContext(input: AtlasInsightInput): { preamble: string; system: string; messages: AiMessage[] }`, which is pure.
  - `atlasInsight(db, ai, userId, sessionId, positionIdx, now): Promise<{ kind: 'insight'; text: string } | { kind: 'crisis' }>`
  - `SessionCard.atlasInsight: string | null` in the session API and the journal entry API.

**Files:**
- Create `packages/apps/aporia/src/server/migrations/0012_atlas_insight.ts`: `ALTER TABLE session_card ADD COLUMN atlas_insight TEXT` and `ADD COLUMN atlas_insight_at TEXT`. Register it in `migrations/index.ts`.
- Create `packages/apps/aporia/src/server/atlas-insight.ts`.
  - **`buildAtlasInsightContext`:**
    - It throws, as `buildDialogContext` does, unless `rulesBlock` starts with `SAFEGUARDS_BLOCK`.
    - `system` = the rules block, the spread name, the one card's lines (the same fields as `dialog.ts` `cardLines`, plus the rejected note when rejected), and then `ATLAS_INSIGHT_INSTRUCTION`.
    - `messages` = `[{ role: 'user', content: situation }]`.
  - **`ATLAS_INSIGHT_INSTRUCTION`** (verbatim):
    `Tryb: Wgląd Atlasu. Wyjaśnij, co ta karta w tej pozycji może znaczyć dla opisanej sytuacji — wyłącznie jako hipotezy, nie jako prawdy. Podaj 2–3 wskazówki, jak można ją odczytać. Zakończ 1–2 pytaniami do samodzielnego wglądu. Nie doradzaj, co zrobić, nie przewiduj przyszłości, nie stawiaj diagnoz, nie odwołuj się do ezoteryki ani mocy kart. Najwyżej około 150 słów.`
  - **`atlasInsight`:**
    - **Refusals before the AI call:**
      - `closed` when the session is not open
      - `bad-position` when the card is unknown
      - `not-revealed` when the card is not revealed
      - 409 `insight-exists` when a reading is already saved (the body carries the saved `text`)
      - `busy` when a request for the same `sessionId:positionIdx` is in flight (an `inFlight` map like `dialog.ts`)
    - **The call:** `ai.run('reading', { …, safetyText: undefined, promptKey: 'persona', maxOutputTokens: 1200 })`, in the session's `contentLocale`.
    - **Crisis:** close the session as `crisis` and return `{ kind: 'crisis' }`.
    - **Otherwise:** in one transaction, re-check that the session is open and the field is still null, then store `atlas_insight` and `atlas_insight_at`.
- Modify `packages/apps/aporia/src/server/routes.ts`: add `POST /sessions/:id/cards/:pos/atlas-insight`, with no body. It answers 200 `{ text }`, `{ crisis: true }`, or the SessionError/AiError mapping the dialog route uses (`budget`, `user-quota`, `unavailable`).
- Modify `packages/apps/aporia/src/server/sessions.ts`: select `atlas_insight` into `SessionCard.atlasInsight` for the session and journal reads.
- Modify `packages/apps/aporia/src/server/dialog.ts`: when set, `cardLines` adds `WGLĄD ATLASU (twoja wcześniejsza odpowiedź) / atlas reading: <text>`, and `DialogContextInput.cards[]` gains `atlasInsight: string | null`.
- Modify `packages/apps/aporia/src/web/api.ts`: add `atlasInsight(sessionId, pos)` and `SessionCard.atlasInsight`.
- Modify `packages/apps/aporia/src/web/components/CardDetail.tsx` (from Task 11):
  - With no saved reading, an open session shows a **Wgląd Atlasu** button (≥44 px, secondary style), with `aria-busy` while loading.
  - The saved reading shows under a "Wgląd Atlasu" heading, rendered with `AiText`.
  - On crisis, call the page's `onCrisis`.
  - Errors show through `errorText`.
  - A closed session shows the saved reading only.
- Modify `packages/apps/aporia/src/web/pages/JournalEntry.tsx`: show the saved reading per card under the same heading.
- Modify `packages/apps/aporia/src/web/locales/pl.ts` and `en.ts`:
  - `card.atlasInsight`: "Wgląd Atlasu" / "Atlas insight"
  - `card.atlasInsightLoading`: "Atlas czyta kartę…" / "Atlas is reading the card…"
  - `errors.insightExists`: "Wgląd tej karty jest już zapisany." / "This card already has an Atlas insight."
- Modify `packages/platform/ai/src/fake-model.ts` (Task 9), only if needed: return a short scripted reading for the Wgląd prompt, so `pnpm screens` and the local server show a realistic text.
- Test:
  - `packages/apps/aporia/test/atlas-insight.test.ts` (create)
  - `test/routes.test.ts`
  - `test/dialog.test.ts`
  - `test/web/session-page.test.tsx` or `test/web/spread-board.test.tsx`
  - `test/web/journal.test.tsx`

**Steps:**
- [ ] **Step 1: Write failing tests.**
  - **`buildAtlasInsightContext`:**
    - It opens with the safeguards and contains the instruction verbatim.
    - It holds exactly one card's lines, no other card's name, and never the user's insight.
    - It throws on a rules block without the safeguards.
  - **`atlasInsight`:**
    - The reading is stored once.
    - A second call answers `insight-exists` with the saved text and makes no AI call.
    - It is refused on an unrevealed card, a closed session or an unknown position.
    - Two parallel calls give one AI call and one `busy`.
    - A crisis closes the session and stores nothing.
    - The `budget` AiError is mapped by the route.
    - No dialog turn is used (`dialogTurnsUsed` is unchanged).
  - **Dialog:** `cardLines` includes the saved reading when present, and has no such line when null.
  - **Migration 0012:** it adds both columns, keeps existing rows (null), and is idempotent through the runner.
  - **Web:**
    - The button shows only for a revealed card in an open session with no reading.
    - Clicking it shows the loading state, then the reading under its heading, and the button is gone.
    - A crisis calls `onCrisis`.
    - A closed session shows the reading and no button.
    - The journal entry shows the reading.
- [ ] **Step 2:** Run `pnpm -F @cortex/app-aporia test`. Expected: FAIL.
- [ ] **Step 3:** Implement. Use only `ap-*` colours on app pages.
- [ ] **Step 4:** Run `pnpm -r test && pnpm -r typecheck && pnpm build`. Expected: PASS.
- [ ] **Step 5:** `git commit -m "feat(aporia): Wgląd Atlasu, an on-demand reading per revealed card"`
