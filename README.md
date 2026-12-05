# Cortex

Cortex is a small multi-app platform: one Express 5 host, one React web shell, and a set of platform packages (auth, per-app SQLite databases, i18n, AI gateway with spend tracking). Individual apps live in `packages/apps/<slug>` and are registered at build time. The host serves the web bundle, the API under `/api`, and `/api/health`.

## Local setup

```bash
cp .env.example .env
openssl rand -base64 48   # paste into BETTER_AUTH_SECRET
openssl rand -base64 48   # paste into PHRASE_PEPPER
pnpm install
read -s P && echo "$P" | pnpm create:superadmin you@example.com "Name"
pnpm dev:host
pnpm dev:web
```

## Adding an app

1. Create `packages/apps/<slug>` with a package named `@cortex/app-<slug>`.
2. Export `./server` (`{ meta, server }`) and `./web` (`default: AppWeb`); provide `meta.ts` and migrations (`NNNN_description.ts`).
3. Add `"@cortex/app-<slug>": "workspace:*"` to `dependencies` in both `apps/host/package.json` and `apps/web/package.json` so the generated registries resolve.
4. Run `pnpm build`. Each app is type-checked and tested; apps that fail are excluded from the registries (and reported) instead of breaking the platform build.

## AI prices

`MODEL_PRICES` in `packages/platform/ai/src/prices.ts` holds Anthropic first-party list prices in USD per million tokens (input/output): `claude-opus-5-5` 4/20, `claude-sonnet-5-5` 2/10, `claude-haiku-5-5` 0.10/0.50. Thinking tokens are billed as output. Any other model id, including Bedrock ids, is charged at the conservative fallback of 15/75 and logs one warning per unpriced model; add its list price to the table to make spend exact. Check the prices against Anthropic's pricing page before a deploy.

## Deploy

```bash
pnpm deploy:remote
```

This SSHes to the server and runs `pnpm run deploy` there: backup, `git pull --ff-only`, install, build, `pm2 startOrReload`, health check. (`pnpm deploy` alone is a pnpm built-in, hence `pnpm run deploy`.) Backups: `pnpm backup:db`. Logs: `pnpm logs:remote`.

## Server one-time setup

Host `wm@skravki.eu` (enki), domain `cortex.enki.machineriot.io`.

- Apache reverse proxy vhost with a Let's Encrypt certificate is already installed; it proxies to `127.0.0.1:3102`. Port 3101 is taken on that server, so Cortex uses 3102.
- `~/cortex` is a symlink to `/var/www/html/cortex`.
- In `~/cortex`, `cp .env.example .env` and set `PORT=3102` and `CORTEX_BASE_URL=https://cortex.enki.machineriot.io`. Generate `BETTER_AUTH_SECRET` and `PHRASE_PEPPER` with `openssl rand -base64 48`.
- Back up `PHRASE_PEPPER` outside the server (password manager). Losing it invalidates every phrase.
- Then:

```bash
pnpm install && pnpm build && pm2 start ecosystem.config.cjs && pm2 save
read -s P && echo "$P" | pnpm create:superadmin you@example.com "Name"
pm2 restart cortex
```
