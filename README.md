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

- Reset a password: `read -rs P1; read -rs P2; printf '%s\n%s\n' "$P1" "$P2" | pnpm reset:password person@example.com`. Use `IFS= read -rs` instead if the password may contain leading or trailing spaces (plain `read` strips them; `create:superadmin` rejects such passwords). It ends all of that person's sessions. App admins and the superadmin can also set a member's password from the Members panel.
