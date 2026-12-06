# Cortex

Cortex is a small multi-app platform: one Express 5 host, one React web shell, and a set of platform packages (auth, per-app SQLite databases, i18n, AI gateway with spend tracking). Individual apps live in `packages/apps/<slug>` and are registered at build time. The host serves the web bundle, the API under `/api`, and `/api/health`.

## Local setup

```bash
cp .env.example .env
openssl rand -base64 48   # paste into BETTER_AUTH_SECRET
openssl rand -base64 48   # paste into PHRASE_PEPPER
pnpm install
read -rs P1; read -rs P2; printf '%s\n%s\n' "$P1" "$P2" | pnpm create:superadmin you@example.com "Name"
pnpm dev:host
pnpm dev:web
```

## Adding an app

1. Create `packages/apps/<slug>` with a package named `@cortex/app-<slug>`.
2. Export `./server` (`{ meta, server }`) and `./web` (`default: AppWeb`); provide `meta.ts` and migrations (`NNNN_description.ts`).
3. Add `"@cortex/app-<slug>": "workspace:*"` to `dependencies` in both `apps/host/package.json` and `apps/web/package.json` so the generated registries resolve.
4. Run `pnpm build`. Each app is type-checked and tested; apps that fail are excluded from the registries (and reported) instead of breaking the platform build.

## Accounts and members

Admin → Members (`/<slug>/admin`) manages who can use an app:

- **Adding people.** The superadmin adds accounts as `admin` or `member`. An app admin adds `member` accounts to their own app only; granting or removing the `admin` role stays with the superadmin (the API answers 403, and app admins see roles as text). An email that already has an account is attached to the app with its existing password instead of creating a second user; adding someone who is already a member answers 409.
- **Password reset.** "Set new password" on a member row asks for the password twice (12+ characters) and signs that person out everywhere. The superadmin can reset any credential account in the app except a superadmin's. An app admin can reset a `member` of their own app only when that person has no other role and no access to any other app. The panel shows the button only on rows the server accepts (`canReset` in `GET /api/admin/apps/<slug>/members`), and a refused change answers `admin-only` or `other-apps`, which the panel turns into a message that says to ask the superadmin. A superadmin password is reset only on the server with `pnpm reset:password` (see below).
- The owner row (the superadmin) cannot be changed or removed.
- **Invite links.** Admin → Links lists an app's invite links, and an admin can copy an active link's URL at any time with "Kopiuj link" (`GET /api/admin/apps/<slug>/share-links/<id>/url`). The token is stored encrypted at rest (AES-256-GCM, key derived from `BETTER_AUTH_SECRET`); links created before this change cannot be copied. Rotating `BETTER_AUTH_SECRET` makes stored tokens uncopyable, but the links keep working.

## APORIA

- **Admin → Zasady.** The agent principles and the manifest entries are rows in the app's `rule` table (the text per language lives in `rule_text`); app admins add, edit, reorder, archive and restore them, and the next AI turn and the landing page use the edited text. Archived rules never reach the AI or the landing page. A later migration never overwrites an edited row. The 6 safeguards are fixed in code (`SAFEGUARDS` in `packages/apps/aporia/src/server/rules.ts`), shown read-only in the tab, and always open the app's part of the AI system text: they go right after the platform safety rules, ahead of the persona (Admin → Prompty) and the editable rules. Every dialog turn and every Admin → Prompty test run sends them in that order. Change them only with a code change and its tests.
- **Public manifest.** `GET /api/a/aporia/manifest` needs no sign-in, because the signed-out landing page shows the manifest. It is read-only and returns only each entry's `title` and `body` (`Cache-Control: no-cache`, so an edit shows on the next load).
- **Language.** Content has one main language per app; see Translations below.
- **Wgląd Atlasu.** An on-demand AI reading of one revealed card. It is saved once per card (a second request answers 409 with the saved text) and counts against the AI limits, not against dialog turns.
- **Typeface.** Only Lato 400 ships (`@fontsource/lato`, OFL-1.1). The package has no Medium (500) weight, so names and the signature render at Regular.

## Theme

The header menu has **Motyw**: Auto, Jasny, Ciemny. The choice is stored in `localStorage` under `cortex.theme`. The default is Auto, which follows the system and reacts when the system setting changes. It applies on app pages only; the catalogue, login and admin keep the neutral look.

## Translations

Each app has one main language, set in Ustawienia → Język główny (`pl` by default). Cards, spreads and rules have one editor in the main language and a **Tłumaczenie** picker for the other UI locales, each marked complete, partial or missing. Saving a translation never changes the main text. A field without a translation falls back to the main language. A session uses the user's UI locale when the drawn cards and the spread are complete in it, otherwise the main language. Rules and the persona stay in the main language.

## Screen registry

```bash
pnpm screens
```

Builds the app, starts the host on a temporary data directory, seeds it through the real paths and captures every screen at 375×812 and 1280×800 (app screens in light and dark). Output goes to `.superpowers/screens/<date>/`, with `index.md` listing each PNG (id, route, role, state, mode, viewport, file). The run empties that day's folder first. It fails on horizontal overflow at 375 px; `SCREENS_OVERFLOW=warn` reports the overflow without failing.

## Fake AI for screenshots

`CORTEX_AI_FAKE=1` replaces the model with a scripted one. Use it locally and for `pnpm screens` only. The host refuses to start with it when `NODE_ENV=production`.

## AI providers

`AI_PROVIDER` picks the provider (`openai` by default; also `anthropic`, `bedrock`, `gemini`), with the matching key in `.env`. Default models per tier are in `packages/platform/ai/src/provider.ts`; override them with `<PREFIX>_MODEL_<TIER>` in `.env` or per app and task in Admin → AI. Run `pnpm ai:live-check` (about $0.30) after changing a provider or model: it runs the APORIA admin scenarios against the real models.

## AI prices

`MODEL_PRICES` in `packages/platform/ai/src/prices.ts` holds Anthropic first-party list prices in USD per million tokens (input/output): `claude-opus-5-5` 4/20, `claude-sonnet-5-5` 2/10, `claude-haiku-5-5` 0.10/0.50. Thinking tokens are billed as output. Any other model id, including the OpenAI and Bedrock ids, is charged at the conservative fallback of 15/75 and logs one warning per unpriced model; add its list price to the table to make spend exact. Check the prices against Anthropic's pricing page before a deploy.

Each user may make `AI_USER_DAILY_CALLS` AI calls per app per UTC day (default 80; each APORIA turn is two calls: the safety check and the reply). A value that is not a positive whole number makes the app fail to load. A turn has 100 seconds: the safety check gets up to 20 and the reply the rest, at most 75.

## Deploy

```bash
pnpm deploy:remote
```

This SSHes to the server and runs `pnpm run deploy` there: backup, `git pull --ff-only`, install, build, `pm2 startOrReload`, health check. The deploy fails if any app reports a status other than `ok`; the new code is live by then, so check `pm2 logs cortex`. (`pnpm deploy` alone is a pnpm built-in, hence `pnpm run deploy`.) Backups: `pnpm backup:db`. Logs: `pnpm logs:remote`.

**Rollback.** APORIA migrations 0008–0012 are forward-only, and the previous build (cf8e508) cannot run on a migrated database, so rolling back the code alone is not safe. Rehearse the deploy first on a copy of the production database; the dry run covers 0008–0012. To roll back: stop `cortex` in pm2, restore the pre-deploy `backups/<timestamp>/**/*.db.gz` into `data/` at the same paths, delete the `*.db-wal` and `*.db-shm` files beside them, then deploy cf8e508. Everything written after the deploy is lost with the restored database.

**Persona prompt on deploy.** On every boot the host compares each app's default prompt (APORIA's persona) with the active version. While the active version is a system version (created by `system`), a changed default becomes a new active system version, so a deploy upgrades the persona by itself. Once an admin activates a version they created in Admin → Prompty, deploys never replace it. To keep an older text, save it as a new version and activate that: reactivating an old *system* version is switched back to the current default on the next boot. After a deploy, check that Admin → Prompty shows the expected version as active.

## Server one-time setup

Host `wm@skravki.eu` (enki), domain `cortex.enki.machineriot.io`.

- Apache reverse proxy vhost with a Let's Encrypt certificate is already installed; it proxies to `127.0.0.1:3102`. Port 3101 is taken on that server, so Cortex uses 3102. The host listens on `HOST` (default `127.0.0.1`) and the pm2 ecosystem pins `PORT=3102`, which wins over `.env`.
- Clone the repository to `/var/www/html/cortex` and symlink it as `~/cortex`, the same layout as centurion. This is safe only while no Apache vhost serves `/var/www/html` (on enki the default vhost serves `/var/www/empty`); check that `http://<server-ip>/cortex/.env` returns 404. If a vhost ever serves that tree, add `<Directory /var/www/html/cortex> Require all denied </Directory>`.
- After the first start, run `chmod -R go-rwx data` so the databases are owner-only (the directory's group is `www-data`).
- Work under `umask 077` in the shell that creates the files and starts pm2 (a pm2 daemon that is already running keeps its own umask, which is why the chmod above is needed on enki). `scripts/backup.sh` sets `umask 077` itself.
- In `~/cortex`, `cp .env.example .env`, then `chmod 600 .env`, and set `CORTEX_BASE_URL=https://cortex.enki.machineriot.io`. Generate `BETTER_AUTH_SECRET` and `PHRASE_PEPPER` with `openssl rand -base64 48`.
- Back up `PHRASE_PEPPER` outside the server (password manager). Losing it invalidates every phrase.
- Then:

```bash
umask 077
pnpm install && pnpm build && pm2 start ecosystem.config.cjs && pm2 save
read -rs P1; read -rs P2; printf '%s\n%s\n' "$P1" "$P2" | pnpm create:superadmin you@example.com "Name"
pm2 restart cortex
```

- Reset a password: `read -rs P1; read -rs P2; printf '%s\n%s\n' "$P1" "$P2" | pnpm reset:password person@example.com`. Use `IFS= read -rs` instead if the password may contain leading or trailing spaces (plain `read` strips them; `create:superadmin` rejects such passwords). It ends all of that person's sessions and checks the new password against the stored hash without signing in, so no new session is left behind. App admins and the superadmin can also set a member's password from the Members panel.
