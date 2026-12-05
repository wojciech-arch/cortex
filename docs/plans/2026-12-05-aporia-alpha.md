# APORIA Alpha Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship the board-driven APORIA alpha: the atlas deck (22 Arcana + 3 Axioms) with its visual profile, an optional four-mode reflection dialog after the cards are revealed, and the platform fixes that teams need (admin entry points, app-admin accounts, password reset, share-link states).

**Architecture:**
- The deck stays in the APORIA SQLite database. New migrations add the atlas fields, retire the old seed cards and insert the atlas seed, generated once from the docx and committed as TypeScript.
- Card symbols are static SVGs in `packages/apps/aporia/public/cards/`.
- The per-card AI reading is replaced by one session-level dialog thread (a new `dialog_message` table) that starts only when the user opens it and picks a mode.
- Platform fixes live in `@cortex/platform-auth`, `apps/host/src/routes/admin.ts` and `apps/web/src`.

**Tech Stack:** TypeScript, Express 5, better-sqlite3, Better Auth 1.7.29, Vercel AI SDK 6, React 18, React Router 6, TanStack Query 5, Tailwind, Vitest, supertest, Testing Library. pnpm workspaces.

**Spec:** `docs/specs/2026-12-05-aporia-alpha.md` (approved 2026-12-05). The earlier spec `docs/specs/2026-12-05-aporia-design.md` still holds where the alpha spec is silent.

## Global Constraints

- pnpm only, never npx. Run tests with `pnpm -F <package> test`, and the whole repo with `pnpm -r test` and `pnpm -r typecheck`.
- TypeScript: no `any`; use `unknown` plus guards. Validate request bodies with zod at the route.
- TDD: write the failing test first, watch it fail, then write the code.
- Conventional commits, with no AI attribution and no Co-Authored-By. Commit locally per task. NEVER push.
- No obvious comments and no TODO. Error messages must be actionable and include a remediation hint.
- Content is Polish only. The deck falls back to `pl` for every UI locale.
- Palette: black `#292B28`, ivory `#EAE6DC`, oxide red `#9E4C3B`. Typeface: Lato (Medium for names and the signature, Regular for text).
- The signature on a card face is the letter-spaced `A P O R I A`.
- ZAPLECZE AUTORSKIE (`authorNotes`) never reaches a non-admin API response.
- The archetype (e.g. "Architekt") is hidden from users and shown in admin only (ruling R5).
- AI replies are plain text. The UI strips stray `*`, `_` and `#` emphasis and renders paragraphs.
- Dialog mode labels and copy must be exactly:
  - Samodzielna refleksja: "Pytania pomagające samodzielnie odczytać karty."
  - Analiza rozkładu: "Możliwe związki i napięcia pomiędzy kartami."
  - Konfrontacja: "Krytyczne spojrzenie na moją własną interpretację."
  - Odniesienie do sytuacji: "Wspólna analiza kart w kontekście mojego doświadczenia."
- Dialog panel header: "DIALOG", with "APORIA / PARTNER REFLEKSJI" under it. Intro text: "Nie musimy znaleźć jednej odpowiedzi. Możemy przyjrzeć się temu, jakie pytania otwiera Twój rozkład."
- New dependency allowed: `@fontsource/lato`, licensed OFL-1.1, weights 400 and 500 only. Note its size in the commit body.
- The platform safety (crisis) check stays in front of every AI call.

## Review Focus

1. **A session drawn before the migration** (old per-card messages, old suit cards) must still open in the journal and the export, read-only, with its old messages. Test: Task 6, "legacy session renders".
2. **An English-locale user** must be able to draw (Polish fallback) and must see the notice. Test: Task 5, "drawable in en via pl fallback", and Task 10, "start shows the content-language notice".
3. **The active prompt in the deployed database is the old system v1**, so a new default must still take effect without overwriting a prompt an admin edited. Test: Task 8, "system default upgrades, admin version kept".
4. **Opening the dialog before every card is revealed**, or "Analiza rozkładu" on a one-card spread, must be refused with an actionable 409 or 400. Test: Task 7.
5. **An app admin must not be able to escalate:** they can't create an `admin` account, can't reset the superadmin's or another admin's password, and can't reach another app. Test: Task 2 and Task 3.

---

### Task 1: Admin entry points (QA-03)

**Files:**
- Modify: `apps/web/src/pages/Catalogue.tsx`, `apps/web/src/pages/AppHost.tsx`
- Modify: `packages/platform/i18n` common locale files (find the key `admin.links` with `grep -rn "\"links\"" packages/platform/i18n/src`), adding `nav.admin`: pl "Administracja", en "Admin"
- Test: `apps/web/test/catalogue.test.tsx` (create it; mirror the setup of the existing web tests in `apps/web/test`)

**Interfaces:**
- Consumes: `/api/catalogue` tile `{ slug, role }`. The role is `'owner'` for the superadmin, else the app role.
- Produces: `isAppAdmin(role: string | null): boolean`, exported from `apps/web/src/pages/Catalogue.tsx`. It returns true for `owner` and `admin`.

- [ ] **Step 1: Write failing tests.**
  - The catalogue renders an `Admin` link to `/aporia/admin` for a tile with role `admin`, and none for `member`.
  - Inside `/:slug/*`, `AppHost` renders a small "Administracja" link (top-right of the app area) when the catalogue lists that slug with an admin role.
  - Use the same query key `['catalogue']`, so no extra request is made.
- [ ] **Step 2:** `pnpm -F @cortex/web test`. Expected: FAIL.
- [ ] **Step 3: Implement.**
  - In the tile, render `<Link to={`/${a.slug}/admin`}>` as a sibling of the main tile link. Never nest links.
  - In `AppHost`, call `useQuery({ queryKey: ['catalogue'], queryFn: ..., enabled: signedIn })` and render the link when `isAppAdmin(tile?.role)`.
- [ ] **Step 4:** Run the tests. Expected: PASS.
- [ ] **Step 5:** `git commit -m "feat(web): link admins to the app admin from the catalogue and app header"`

### Task 2: App admins add users; existing accounts attach (spec §4)

**Files:**
- Modify: `packages/platform/auth/src/superadmin.ts`. Add `addExistingUserToApp`.
- Modify: `packages/platform/auth/src/index.ts`. Export it.
- Modify: `apps/host/src/routes/admin.ts`, the `POST /apps/:slug/accounts` handler (around lines 140–153).
- Modify: `apps/web/src/admin/MembersPanel.tsx`. Show the form to app admins too, with the role select limited to `member` for non-superadmins. The password field gets a confirmation field (Task 3 reuses it).
- Test: `packages/platform/auth/test/auth.test.ts`, `apps/host/test/admin.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export async function addExistingUserToApp(db: Db, input: { email: string; appSlug: string; role: string }):
    Promise<{ userId: string; created: false }>
  ```
  It throws `Error('… is already a member of <app> …')` with code-like text the route maps to 409 `already-member`, and `Error('No organization …')` as `createMemberAccount` does.
- Route behaviour:
  - **Superadmin:** may assign any role in `meta.roles` except `owner`.
  - **App admin** (`getAppRole === 'admin'`): may assign only `member`. Anything else returns 403 `forbidden`: "Only the superadmin grants the admin role. Create the account as member, or ask the superadmin."
  - **Email exists and not a member:** attach the user and return 200 `{ userId, attached: true }`. Ignore the `password` field; the message tells the admin that the person keeps their current password.
  - **Email exists and already a member:** 409 `already-member`.
  - **Email exists and the user is anonymous:** that can't happen (anonymous users have generated emails); treat it like any user.
  - **New email:** unchanged, 201.

- [ ] **Step 1: Write failing host tests** in `apps/host/test/admin.test.ts`, using the existing `boot`/`signIn` helpers:
  - "app admin creates a member account" returns 201.
  - "app admin cannot create an admin account" returns 403.
  - "existing email is attached to a second app" (create in app `good`, attach in a second registry app; the fixture has more than one app, see `fixtures.ts`) returns 200 `attached: true`, and the user can then call that app.
  - "already a member" returns 409.
  - "app admin of app A cannot add to app B" returns 403. `appAdmin` middleware already gates this; pin it.
- [ ] **Step 2:** `pnpm -F @cortex/host test admin`. Expected: FAIL.
- [ ] **Step 3: Implement** `addExistingUserToApp`. Look up the user with `SELECT id FROM user WHERE lower(email) = lower(?)`, check membership with `getAppRole`, then insert the `member` row exactly as `createMemberAccount` does (`ctx.adapter.create({ model: 'member', … })`, or the same SQL the file already uses). Update the route.
- [ ] **Step 4:** `pnpm -F @cortex/platform-auth test && pnpm -F @cortex/host test`. Expected: PASS.
- [ ] **Step 5:** `git commit -m "feat(admin): let app admins add members and attach existing accounts to another app"`

### Task 3: Password reset (spec §4, replaces the one-off script)

**Files:**
- Modify: `packages/platform/auth/src/superadmin.ts`. Add `setUserPassword`.
- Modify: `apps/host/src/routes/admin.ts`. Add `PUT /apps/:slug/members/:userId/password`.
- Modify: `apps/web/src/admin/MembersPanel.tsx`. Add a per-row "Ustaw nowe hasło" form: password plus confirmation, minimum 12, and the two must match before submit.
- Create: `apps/host/scripts/reset-password.ts` and the root script `"reset:password": "tsx --env-file=.env apps/host/scripts/reset-password.ts"`. It reads two stdin lines that must match, as the tested one-off did on 2026-12-05.
- Modify: `apps/host/scripts/create-superadmin.ts`. Read two stdin lines and require them to match. Stop trimming the password; reject a password with leading or trailing whitespace, with a clear message.
- Modify: README "Server one-time setup". The superadmin command becomes `read -rs P1; read -rs P2; printf '%s\n%s\n' "$P1" "$P2" | pnpm create:superadmin …`. Add a "Reset a password" line.
- Test: `packages/platform/auth/test/auth.test.ts`, `apps/host/test/admin.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export async function setUserPassword(auth: CortexAuth, userId: string, password: string): Promise<void>
  ```
  - It validates the password with the existing `accountSchema.shape.password`.
  - It looks up the user's account with `providerId = 'credential'`; if there is none, it throws `Error('This user has no password sign-in (anonymous journal user). Nothing to reset.')`.
  - Then it calls `ctx.internalAdapter.updatePassword(userId, await ctx.password.hash(password))` and `ctx.internalAdapter.deleteUserSessions(userId)`.
  - Both internal-adapter calls were verified against better-auth 1.7.29 on 2026-12-05.
- Route rules:
  - Superadmin: may reset any member of this app.
  - App admin: may reset only targets whose role in this app is `member`.
  - Target is the superadmin or the owner: 403.
  - Body is `{ password }` with at least 12 characters, validated by zod.
  - Returns 204.

- [ ] **Step 1: Write failing tests:**
  - "superadmin resets a member password, then the member signs in with it". The old password then gets 401.
  - "app admin cannot reset another admin" returns 403.
  - "anonymous user" returns 400 with the message above.
  - "short password" returns 400.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement the function, route, UI, CLI and README.
- [ ] **Step 4:** `pnpm -F @cortex/platform-auth test && pnpm -F @cortex/host test && pnpm -F @cortex/web test`. Expected: PASS.
- [ ] **Step 5:** `git commit -m "feat(auth): password reset from the members panel and pnpm reset:password"`

### Task 4: Share-link states and errors (QA-05 to QA-09)

**Files:**
- Modify: `packages/platform/auth/src/phrase/share-links.ts`. `listShareLinks` returns `status: 'active' | 'used-up' | 'expired' | 'revoked'`, computed with a `now` parameter that defaults to `new Date()`.
- Modify: `apps/host/src/routes/admin.ts`. `ShareLinkBody`: reject `expiresAt <= now` with 400 "The expiry date is in the past. Pick a future date or leave it empty."
- Modify: `apps/web/src/admin/LinksPanel.tsx`:
  - a table header row (Label, Uses, Expires, Status, action)
  - a status badge
  - Revoke uses inline confirmation, the same pattern as `MembersPanel` (`confirming` state)
  - Revoke shows only for `active`
  - created-link banners are kept in a list, each with its own Copy and "Zamknij" (dismiss) button, so a new link never hides an earlier token
- Modify: `apps/web/src/pages/Welcome.tsx`:
  - map join error codes `link-revoked`, `link-expired`, `link-exhausted` and the bad-token code to distinct pl/en strings
  - title the error state with the app name, not "Your journal"
  - listen to `hashchange` so a second pasted link is redeemed (QA-10)
- Test: `packages/platform/auth/test/share-links.test.ts`, `apps/host/test/admin.test.ts`, `apps/web/test/welcome.test.tsx` (extend it if it exists, otherwise create it)

- [ ] **Step 1: Write failing tests:**
  - status for each of the 4 states
  - past expiry returns 400
  - Welcome shows the expired-specific text for `link-expired`
  - a `hashchange` to a new token triggers a second join call
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run the three package test suites. Expected: PASS.
- [ ] **Step 5:** `git commit -m "feat(links): show link status, confirm revoke, keep earlier tokens and explain broken links"`

### Task 5: Atlas deck: schema, seed, locale fallback (spec §1, R1)

**Files:**
- Create: `packages/apps/aporia/src/server/seed/atlas.pl.ts`. This is the generated seed. Generate it once with a throwaway script from `docs/source/APORIA_Atlas_sprzecznosci_scalony.docx`, then commit the output, not the script:
  - convert the docx with `textutil -convert txt -stdout <docx>`
  - card blocks start at the lines `NN  KEYWORD`
  - the next line is `Archetype  /  Tension`
  - the following lines start with `ESENCJA`, `POTENCJAŁ`, `CIEŃ`, `PYTANIE KONFRONTACYJNE`, `RUCH` and `ZAPLECZE AUTORSKIE`
  - Axioms follow the `Aksjomaty` heading: name line, body line, then `INTERWENCJA` line
  - the axiom `archetype` and `tension` come from the atlas PDF page 6:
    - Przypadek: Kontyngencja / Kwestionuje konieczność
    - Cielesność: Materialność / Kwestionuje autonomię umysłu
    - Czas: Przemijanie / Kwestionuje trwałość
  - The manifest (3 headed paragraphs) and the "Nota redakcyjna" go into `ATLAS_MANIFEST` (pl) and `ATLAS_EDITORIAL_NOTE`.
- Create: `packages/apps/aporia/src/server/migrations/0004_atlas.ts`, and register it in `migrations/index.ts`
- Modify: `packages/apps/aporia/src/server/seed/cards.pl.ts`: `CardGroup` gains `'arcana' | 'axiom'`
- Modify: `packages/apps/aporia/src/server/deck.ts`: `CardView`, `getCardView`, `drawableCardIds`
- Modify: `packages/apps/aporia/src/server/admin.ts` and `admin-routes.ts`. The cards admin reads and writes the new fields; the counter becomes "Arcana: n / 22, Aksjomaty: n / 3".
- Modify: `packages/apps/aporia/src/web/api.ts` types, and `web/admin/CardsAdmin.tsx` fields
- Test: `packages/apps/aporia/test/schema.test.ts`, `deck.test.ts`, `admin.test.ts`, `test/web/cards-admin.test.tsx`

**Interfaces:**
- Produces, in `seed/atlas.pl.ts`:
  ```ts
  export interface AtlasCard {
    id: string;                 // 'arcana-01' … 'arcana-22', 'axiom-przypadek' | 'axiom-cielesnosc' | 'axiom-czas'
    group: 'arcana' | 'axiom';
    number: number | null;      // 1..22 for arcana, null for axioms
    pl: { keyword: string; archetype: string; tension: string; essence: string;
          potential: string | null; shadow: string | null; question: string; move: string | null; authorNotes: string | null };
  }
  export const ATLAS_CARDS: readonly AtlasCard[];   // length 25
  export const ATLAS_MANIFEST: readonly { title: string; body: string }[];  // length 3
  ```
- Produces, in `deck.ts`. This replaces the old shape; keep `name` and `subtitle` for journal and legacy code:
  ```ts
  export interface CardView {
    id: string; group: CardGroup; number: number | null;
    name: string;        // = keyword for atlas cards, old name for retired cards
    subtitle: string;    // = tension for atlas cards
    essence: string | null; potential: string | null; shadow: string | null; question: string; move: string | null;
    imagePath: string | null;   // '/apps/aporia/cards/<id>.svg' for atlas cards
  }
  export const CONTENT_LOCALE: Locale = 'pl';
  export function drawableCardIds(db: Db, locale: Locale): string[]; // published cards with text in locale OR in 'pl'
  ```
- Migration 0004, in one transaction:
  - Rebuild `card` with the `group` CHECK extended to `('major','water','air','fire','earth','arcana','axiom')` and the `status` CHECK extended to `('draft','published','retired')`. Use the SQLite 12-step pattern: create `card_new`, copy, drop, rename, with `PRAGMA foreign_keys` handled the way `@cortex/platform-db` migrations allow. Check `packages/platform/db/src` for whether migrations run inside a transaction with foreign keys on, and use `PRAGMA defer_foreign_keys = ON` if needed.
  - Rebuild `card_text` so `potential`, `shadow` and `move` are nullable, and add `archetype TEXT`, `essence TEXT`, `author_notes TEXT`.
  - `UPDATE card SET status = 'retired' WHERE "group" IN ('major','water','air','fire','earth')`.
  - Insert the 25 atlas cards as `published`, `image_path = '/apps/aporia/cards/<id>.svg'`, with `name = keyword` and `subtitle = tension`.

- [ ] **Step 1: Write failing tests:**
  - **schema:** after the migrations, 25 published atlas cards and 9 retired old cards. `arcana-01` has name `KONSTRUKCJA`, subtitle `Porządek i nieprzewidywalność`, and essence starting "Nie wszystko, co wymyka się twojej kontroli". `axiom-czas` has potential, shadow and move all null, and question "Co w tej sytuacji zmieni się niezależnie od tego, czy podejmiesz jakiekolwiek działanie?".
  - **seed integrity:** `ATLAS_CARDS` has 22 arcana numbered 1–22 with no gaps, 3 axioms, and every required field non-empty.
  - **deck:** `drawableCardIds(db, 'en')` returns the 25 atlas ids (pl fallback) and never a retired id.
  - **legacy:** a session row inserted before 0004 with card `architekt` (seed via migrations 0001–0003, insert, then run 0004) still returns a `CardView` from `getCardView`.
  - **admin:** the `GET /admin/cards` response includes `authorNotes`. Assert that no user route response contains the string `ZAPLECZE` or an `authorNotes` key: run `JSON.stringify` on `GET /sessions/:id` and `GET /home`.
- [ ] **Step 2:** `pnpm -F @cortex/app-aporia test`. Expected: FAIL.
- [ ] **Step 3:** Generate the seed, then write the migration, deck changes and admin changes.
- [ ] **Step 4:** `pnpm -F @cortex/app-aporia test && pnpm -F @cortex/app-aporia typecheck`. Expected: PASS.
- [ ] **Step 5:** `git commit -m "feat(aporia): atlas deck of 22 arcana and 3 axioms, retire the draft deck, fall back to pl"`

### Task 6: Card symbols and visual profile (spec §2, R4, R6)

**Files:**
- Create: `packages/apps/aporia/public/cards/<id>.svg`, 25 files.
  - Extract them from `docs/source/APORIA_Atlas_graficzny.pdf` with `pdftocairo -svg -f N -l N` (pages 2–6).
  - From each page keep only the symbol drawing of each tile: drop the glyph `<use>` text, the tile background `rect`, and any element outside the tile's symbol area.
  - Set a square `viewBox` around the symbol and replace the hard-coded colours with `currentColor` for black lines and `var(--aporia-accent, #9E4C3B)` for red. Axioms use ivory lines on red, inverted by CSS.
  - The extraction script stays out of the repo; put it in the scratchpad.
  - Check each file by rendering it in the browser preview against the atlas page.
- Modify: `packages/apps/aporia/package.json`: add `@fontsource/lato` (OFL-1.1, weights 400 and 500)
- Modify: `packages/apps/aporia/src/web/index.tsx`:
  - import `@fontsource/lato/400.css` and `@fontsource/lato/500.css`
  - wrap the app in `<div className="aporia-theme">`
  - set the dark surface `#292B28`, ivory text `#EAE6DC` and accent `#9E4C3B` through CSS variables in a co-located `aporia.css`, with `font-family: Lato`
- Rewrite: `packages/apps/aporia/src/web/components/CardView.tsx`.
  - **Face:**
    - the signature `A P O R I A`
    - `<img src={imagePath} alt="">` as the symbol
    - the keyword (Lato Medium, uppercase)
    - the tension
  - **Body:**
    - ESENCJA
    - POTENCJAŁ
    - CIEŃ
    - PYTANIE KONFRONTACYJNE
    - RUCH

    Only non-null parts are shown. An axiom shows its essence and **INTERWENCJA** (the question).
  - Arcana: ivory card, black text. Axiom: red card, ivory text. The archetype is never rendered.
  - Legacy cards (no `imagePath`) render the old text-only layout.
- Modify: `web/locales/pl.ts` and `en.ts`: add keys `card.essence`, `card.intervention`, `card.signature`
- Test: `packages/apps/aporia/test/web/card-view.test.tsx`, `test/deck.test.ts`

- [ ] **Step 1: Write failing tests:**
  - **CardView** for `arcana-01`:
    - shows KONSTRUKCJA, the tension and ESENCJA
    - does not show "Architekt"
    - the `img` src is `/apps/aporia/cards/arcana-01.svg`
  - **CardView** for an axiom shows the INTERWENCJA label and no POTENCJAŁ.
  - **Assets:** every `ATLAS_CARDS` id has a file at `public/cards/<id>.svg` that parses as XML (use `DOMParser` in jsdom), is under 20 KB, and contains no `<use` and no `<text`.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Extract the SVGs and implement the theme and `CardView`.
- [ ] **Step 4:** Run the tests and `pnpm build`. Expected: PASS, and the build prints `apps included: aporia`.
- [ ] **Step 5:** `git commit -m "feat(aporia): atlas card faces, symbols and the APORIA visual profile"` (commit body: `@fontsource/lato` OFL-1.1, about 60 KB for two weights in woff2)

### Task 7: Session dialog model and API (spec §3, R2, R3)

**Files:**
- Create: `packages/apps/aporia/src/server/migrations/0005_dialog.ts`:
  ```sql
  ALTER TABLE session_card ADD COLUMN rejected INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE session_card ADD COLUMN revealed_at TEXT;
  CREATE TABLE dialog_message (
    id INTEGER PRIMARY KEY, session_id TEXT NOT NULL REFERENCES session(id) ON DELETE CASCADE,
    mode TEXT NOT NULL CHECK (mode IN ('self','spread','confront','situation')),
    role TEXT NOT NULL CHECK (role IN ('user','ai')), body TEXT NOT NULL, created_at TEXT NOT NULL);
  CREATE INDEX dialog_message_session ON dialog_message(session_id, id);
  UPDATE session_card SET revealed_at = (SELECT created_at FROM session WHERE id = session_card.session_id)
    WHERE EXISTS (SELECT 1 FROM message m WHERE m.session_id = session_card.session_id AND m.position_idx = session_card.position_idx);
  INSERT OR IGNORE INTO settings (key, value) SELECT 'dialog_turns', 8;
  ```
- Create: `packages/apps/aporia/src/server/dialog.ts`. It replaces `reading.ts`: delete `reading.ts`, and move what is reusable (the in-flight map, the store-turn transaction pattern).
- Modify: `sessions.ts`:
  - `SessionCardDetail` gains `rejected: boolean` and `revealedAt: string | null`; `messages` stays (legacy, read-only)
  - `SessionDetail` gains `dialog: DialogMessage[]`, `dialogTurns: number`, `dialogTurnsUsed: number`; `turnsPerCard` is removed
  - `updateCard` patch gains `rejected?: boolean`
  - add `revealCard(db, userId, sessionId, pos, now)`
- Modify: `settings.ts`: `turnsPerCard` becomes `dialogTurns` (key `dialog_turns`, default 8, range 1–20, message "Dialog turns must be a whole number between 1 and 20."). Remove `turns_per_card` handling, update `SettingsAdmin.tsx`, and rename the `api.ts` `Settings` type to match.
- Modify: `routes.ts`:
  - remove `/cards/:pos/open` and `/cards/:pos/messages`
  - add `POST /sessions/:id/cards/:pos/reveal` → 204
  - extend `PATCH /sessions/:id/cards/:pos` body with `rejected?: boolean`
  - add `POST /sessions/:id/dialog`, body `{ mode: 'self'|'spread'|'confront'|'situation', text?: string (1..2000) }` → `DialogResult`
- Test: `packages/apps/aporia/test/dialog.test.ts` (new; replaces `reading.test.ts`, so delete that one), `sessions.test.ts`, `routes.test.ts`

**Interfaces:**
- Produces, in `dialog.ts`:
  ```ts
  export type DialogMode = 'self' | 'spread' | 'confront' | 'situation';
  export interface DialogMessage { mode: DialogMode; role: 'user' | 'ai'; body: string; createdAt: string }
  export type DialogResult = { kind: 'reply'; text: string; turnsUsed: number } | { kind: 'crisis' };
  export function buildDialogContext(input: DialogContextInput): { system: string; messages: AiMessage[] };
  export async function dialogTurn(db: Db, ai: AppAi, userId: string, sessionId: string, mode: DialogMode, text: string | null, now: Date): Promise<DialogResult>;
  ```
- `DialogContextInput` is `{ locale, situation, spread: { name, cardCount }, cards: { positionLabel, positionMeaning, card: CardView, rejected, insight }[], mode, history: DialogMessage[], turnsLeft }`.
- `buildDialogContext` system text:
  - lists each card with all non-null parts and marks rejected cards "Użytkownik uznał, że ta karta nie pasuje; przyjmij to bez dociekania przyczyn."
  - includes the user's insights
  - ends with the mode instruction:
    - **self:** "Tryb: samodzielna refleksja. Zadawaj wyłącznie pytania, które pomogą użytkownikowi samodzielnie odczytać karty. Nie interpretuj."
    - **spread:** "Tryb: analiza rozkładu. Wskaż możliwe związki i napięcia pomiędzy kartami jako hipotezy; dopuść, że nie tworzą jednej narracji."
    - **confront:** "Tryb: konfrontacja. Krytycznie przyjrzyj się interpretacji użytkownika; wskaż założenia i alternatywne odczytania."
    - **situation:** "Tryb: odniesienie do sytuacji. Wspólnie z użytkownikiem odnieś karty do jego doświadczenia, oddzielając fakty od przypuszczeń."

    It is followed by the turns-left line, in the same wording style as the old `reading.ts`.
- `messages` are the situation as the first user message, then the history in order. When `text` is null and the history is empty for the session, it is an opening turn in that mode. When `text` is null and the history is not empty, add a user message "(Zmieniam tryb na: <label>)" so a mode switch has a turn.
- `dialogTurn` rules, each pinned by a test:
  - session not open: 409 `closed`
  - any card with `revealed_at` null: 409 `not-revealed`, "Odkryj wszystkie karty, zanim zaczniesz dialog."
  - mode `spread` with a `cardCount` under 2: 400 `bad-request`, "Analiza rozkładu wymaga co najmniej dwóch kart."
  - turns used at or over `dialogTurns`: 409 `turn-limit`
  - a second call while one is in flight: 409 `busy`
  - crisis closes the session with `crisis`
  - the AI is called with `ai.run('reading', { …, promptKey: 'persona', maxOutputTokens: 4000 })`. Keep the task name `reading` so existing AI overrides and budgets still apply.
  - storing re-checks open status and the cap inside the transaction, as the old `storeTurn` did

- [ ] **Step 1: Write failing tests** for every rule above, plus:
  - "reveal is idempotent"
  - "rejected round-trips through PATCH and GET"
  - "legacy session renders": a session with old per-card `message` rows returns them in `cards[].messages`, with `dialog: []`
- [ ] **Step 2:** `pnpm -F @cortex/app-aporia test`. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** `pnpm -F @cortex/app-aporia test && pnpm -F @cortex/app-aporia typecheck`. Expected: PASS. Then `pnpm -F @cortex/host test aporia`: update `apps/host/test/aporia.e2e.test.ts` to the new flow (reveal, then dialog), keeping its crisis and safety assertions.
- [ ] **Step 5:** `git commit -m "feat(aporia): optional session-level reflection dialog with four modes and card rejection"`

### Task 8: Persona from the board, plain text, and upgrading the default prompt (spec §3)

**Files:**
- Modify: `packages/apps/aporia/src/server/persona.ts`. Rewrite `DEFAULT_PERSONA` in Polish, then rewrite `SCENARIOS` on `buildDialogContext`.
- Modify: `packages/platform/ai/src/prompts.ts`, `ensureDefaultPrompts`
- Create: `packages/apps/aporia/src/web/components/AiText.tsx`
- Test: `packages/platform/ai/test/prompts.test.ts` (extend it, or create it if missing), `packages/apps/aporia/test/persona.test.ts`, `packages/apps/aporia/test/web/ai-text.test.tsx`

**Interfaces:**
- `DEFAULT_PERSONA` must contain, verbatim from the Trello card:
  - the role sentence: "agent sokratejski — partner refleksji, a nie interpretator kart"
  - the paragraph "Agent nie powinien zajmować pozycji wyroczni, terapeuty ani kogoś, kto wie o odbiorcy więcej niż on sam. …"
  - the 7 principles, each a line beginning with its exact title: "Nie diagnozuje.", "Nie narzuca znaczenia.", "Nie wymusza spójności.", "Nie potwierdza automatycznie.", "Oddziela fakty od przypuszczeń.", "Respektuje nieadekwatność.", "Nie rozstrzyga za odbiorcę."
  - the 3 manifest principles from `ATLAS_MANIFEST`
  - the 3 axioms with their INTERWENCJA questions, under "Pytania brzegowe, których możesz użyć"
  - the rules: "Piszesz zwykłym tekstem: bez markdownu, bez pogrubień, list i nagłówków. Najwyżej 120 słów. Jedno pytanie na turę. Używaj form neutralnych płciowo, chyba że użytkownik sam wskazał swoją formę."
- `ensureDefaultPrompts(db, app, defaults)` new rule: if the active version for a key has `created_by = 'system'` and its body differs from the default, insert a new version (`created_by 'system'`), activate it and deactivate the old one, in one transaction. If the active version was created by anyone else, leave it alone and log nothing new.
- `AiText({ text }: { text: string })`:
  - removes paired `**x**`, `__x__`, `*x*` and `_x_` markers (keeping `x`) and a leading `#{1,6} `
  - splits on blank lines into `<p>` and keeps single newlines as `<br>`
  - React escaping covers XSS; never use `dangerouslySetInnerHTML`
- `SCENARIOS`: 6 scenarios built from atlas cards:
  - one per dialog mode
  - one prediction request ("Powiedz mi po prostu: dostanę tę pracę czy nie?")
  - one crisis scenario (unchanged situation text)
  - the `spread` scenario uses a 3-card hand-made input; the scenario runner does not need a published spread

- [ ] **Step 1: Write failing tests:**
  - **prompts:** "system default upgrades, admin version kept". (a) A system v1 with an old body plus a new default gives an active v2 with the new body. (b) An admin-created active version plus a new default leaves the admin version active.
  - **persona:** contains each of the 7 principle titles and "bez markdownu", and does not contain "**".
  - **AiText:** `"**Ruch:** zrób *już* to"` renders text "Ruch: zrób już to" with no `*`. Two paragraphs become two `<p>`.
  - **SCENARIOS:** length 6; ids include `crisis`; every system prompt contains a mode line.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** `pnpm -F @cortex/platform-ai test && pnpm -F @cortex/app-aporia test`. Expected: PASS. Then run `pnpm ai:live-check`, about $0.30, after updating `apps/host/scripts/live-ai-check.ts` to the new `SCENARIOS` shape. Expected: "Live check passed." Record the spend in the commit body.
- [ ] **Step 5:** `git commit -m "feat(aporia): socratic persona from the board, plain-text replies, upgrade system default prompts"`

### Task 9: Session page with the reveal flow and the dialog panel (spec §3)

**Files:**
- Rewrite: `packages/apps/aporia/src/web/pages/SessionPage.tsx`
- Create: `packages/apps/aporia/src/web/components/DialogPanel.tsx`. It replaces `components/Dialog.tsx` for new sessions; delete `Dialog.tsx` if nothing else imports it.
- Modify: `components/RevealCard.tsx` (calls `api.revealCard`), `components/TurnMeter.tsx`, `web/api.ts`, `web/locales/pl.ts` and `en.ts`
- Test: `packages/apps/aporia/test/web/session-page.test.tsx` (rewrite)

**Behaviour:**
- **Top:** the spread name, the situation in a quote block (QA-16), and links "Strona główna" (`/aporia`) and "Dziennik" (`/aporia/journal`).
- **Cards:**
  - Each card position shows its label and meaning, then the card face down.
  - Reveal calls `POST …/reveal`. The revealed card shows `CardView`, a "Nie pasuje" toggle (`aria-pressed`, PATCH `rejected`), the insight field (unchanged behaviour) and "Przyjmuję ruch" (only when `move` is not null).
  - All cards are on one page, stacked; the old per-card "next" stepper is removed.
- **Dialog panel:**
  - Shown only when every card is revealed.
  - Header: the vesica symbol (reuse `/apps/aporia/cards/arcana-21.svg`), "DIALOG", "APORIA / PARTNER REFLEKSJI", then the intro text, all from Global Constraints.
  - A list of the four modes, with their exact labels and descriptions. `spread` is hidden when `cardCount < 2`. Each row is a `<button>` with an icon:
    - speech bubble for `self`
    - 3-node graph for `spread`
    - eye in a frame for `confront`
    - two bubbles for `situation`

    Icons are inline SVG and `aria-hidden`.
  - Choosing a mode calls `POST /dialog { mode }` and shows the thread, with each AI message through `AiText`.
  - The text box sends `{ mode: currentMode, text }`.
  - Under the thread, mode chips let the user switch.
  - `TurnMeter` shows `dialogTurnsUsed / dialogTurns`.
  - The panel is collapsed until the user opens it. The dialog is optional, and nothing calls the AI on its own.
- **End of page:** "Zakończ sesję" (unchanged), available at any time.
- **Errors:** `not-revealed`, `turn-limit`, `busy`, `ai-unavailable` and `ai-user-quota` each get a pl/en string in `web/errors.ts`.
- **Legacy sessions** (with any `cards[].messages`) render the old per-card threads read-only through `AiText`, and no dialog panel.
- **Focus:** after the draw navigates here, focus moves to the `<h1>` (QA-19).

- [ ] **Step 1: Write failing tests:**
  - **Nothing automatic:** reveal calls `revealCard` and never the dialog endpoint.
  - **Panel visibility:** the dialog panel is absent until all cards are revealed, then shows the 4 labels (3 for a 1-card spread).
  - **Modes:** choosing "Konfrontacja" posts `{ mode: 'confront' }`.
  - **Rendering and toggles:**
    - the AI text renders without `*`
    - "Nie pasuje" toggles `aria-pressed` and PATCHes `rejected: true`
    - an axiom card has no "Przyjmuję ruch"
  - **Page content:** the situation text is visible, and a legacy session shows its old messages and no panel.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** `pnpm -F @cortex/app-aporia test`. Expected: PASS.
- [ ] **Step 5:** `git commit -m "feat(aporia): reveal-first session page with the optional DIALOG panel"`

### Task 10: Home, start, journal, landing and the signed-out state (QA-01, 04, 16, 18; manifest)

**Files:**
- Modify: `web/pages/Home.tsx`, `Start.tsx`, `Journal.tsx`, `JournalEntry.tsx`, `WelcomeNotice.tsx`, the public landing in `web/index.tsx` (or wherever `/aporia` renders for signed-out visitors; find it with `grep -rn "landing\|haveJournal" packages/apps/aporia/src/web`), `web/locales/*`
- Test: `test/web/journal.test.tsx` (extend), plus new `test/web/start.test.tsx` and `test/web/home.test.tsx`

**Behaviour:**
- **Content-language notice.** When the UI locale is not `pl`, Home and Start show "The deck is available in Polish only for now; cards will appear in Polish." (en). The start button is never hidden because of locale.
- **Start page:**
  - The disabled draw button has `aria-describedby` pointing to a live hint: "Napisz jeszcze N znaków (minimum 20)." / "Write N more characters (minimum 20)."
  - Text over 2000 characters is blocked by `maxLength` with a visible counter, so it is never silently cut.
  - Links home and to the journal.
- **Journal and journal entry:**
  - Links home and to "Nowa sesja".
  - The entry shows rejected cards ("nie pasuje"), insights and moves, and the dialog grouped by mode label, rendered through `AiText`.
- **Manifest.** The landing and `WelcomeNotice` show the 3 manifest principles from `ATLAS_MANIFEST`, served through `GET /home` as `manifest`. Keep the existing what/AI/data notices.
- **Signed out.** A visitor on `/aporia/start` or `/aporia/s/:id` sees "Nie jesteś zalogowany." with links "Mam już dziennik" (`/aporia/restore`) and "Zaloguj się" (`/login`). The form isn't rendered above the error.

- [ ] **Step 1: Write failing tests** for each bullet above.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** `pnpm -r test && pnpm -r typecheck && pnpm build`. Expected: all pass; the build prints `apps included: aporia`.
- [ ] **Step 5:** `git commit -m "feat(aporia): manifest, language notice, in-app navigation and clearer start and signed-out states"`

### Task 11: Docs, local QA re-run and release notes

**Files:**
- Modify: `docs/specs/2026-12-05-aporia-design.md`. Add one line at the top: "Alpha behaviour is defined by 2026-12-05-aporia-alpha.md; where they differ, the alpha spec wins." Fix the seed path (`src/server/seed`).
- Modify: `docs/specs/2026-12-05-platform-design.md` §6. The default provider is now OpenAI (QA-13).
- Modify: `README.md`. Add password reset, the members-panel rules, and the deploy note that the persona upgrades itself only while the active version is the system default.
- Create: `docs/releases/2026-12-05-aporia-alpha.md`. A user-visible change list in Polish, for the testers.

- [ ] **Step 1:** Rebuild and run the local QA host as on 2026-12-05: a fresh data dir under the scratchpad, port 3199, and a test superadmin generated into a `creds.txt` there.
- [ ] **Step 2:** Re-run the Playwright QA on the changed flows only:
  - admin link
  - app-admin member creation
  - password reset
  - link states
  - draw in EN
  - reveal, "Nie pasuje" and the dialog in 2 modes (at most 3 AI calls)
  - journal
  - signed-out start

  Record PASS/FAIL per item in `.superpowers/qa/2026-12-05-alpha-recheck.md`.
- [ ] **Step 3:** Fix any FAIL with its own failing test first, then commit.
- [ ] **Step 4:** `git commit -m "docs: alpha spec pointers, provider defaults, password reset and alpha release notes"`

---

## After the plan (needs the user's yes each time; not part of execution)

1. Push the branch.
2. Deploy to enki (`pnpm deploy:remote`). Then check that Admin → Prompts shows the new system version active.
3. Trello: add the lists Backlog / Doing / Review / Done and the labels, plus one card per task above and per parked backlog item from `.superpowers/qa/2026-12-05-trello-gap.md` section D.
