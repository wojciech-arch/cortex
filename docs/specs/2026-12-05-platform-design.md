# Cortex platform design

Status: approved in conversation 2026-12-05. Spec under review.

## Purpose

One repo that hosts several small, mostly AI-backed apps for focused thinking. One catalogue
URL shows tiles; each app lives at its own slug. Each app has its own admin page and its own
users. Polish and English from day one. The first app is APORIA (separate spec).

## Decisions

| # | Topic | Decision |
|---|-------|----------|
| 1 | Audience | No public sign-up, no payments. Access mode per app: `invite` (email invites) or `link-phrase` (shared link → anonymous user + journal phrase). Admins always have real accounts. |
| 2 | Process model | One host process; apps are packages loaded at boot. A failing app is skipped. Moving an app out to its own process stays possible. |
| 3 | Data | `data/platform.db` for the platform, one SQLite file per app. |
| 4 | i18n | i18next + react-i18next, typed keys, one namespace per package. `pl`, `en`. |
| 5 | Hosting | Same server as ghosted-centurion (`skravki.eu`), own pm2 process and port, `cortex.machineriot.io`. |
| 6 | Prompts | Safety rules in code (not editable). App persona/method prompts editable in the app admin, versioned. |
| — | Auth library | Better Auth: admin plugin (superadmin) + organization plugin (one organization per app). |
| — | Base | Port structure, AI provider and deploy flow from ghosted-centurion. |

Out of scope: payments, mobile apps, open self-registration, moving centurion in, Python sidecar,
any app feature.

## 1. Repo and packages

Repo: `cortex`, pnpm workspace, package scope `@cortex/*`, TypeScript strict
(centurion's `tsconfig.base.json`), Node >= 20.

```
apps/host               Express: auth, catalogue API, app loading, serves web build
apps/web                React + Vite + Tailwind shell: catalogue, app routes, admin shell
packages/platform/auth  Better Auth config, role guards
packages/platform/db    SQLite open/migrate helpers, platform migrations
packages/platform/ai    provider + tiers (ported), budget, safety guard, usage log, prompts
packages/platform/i18n  i18next setup, `common` namespace, Locale type
packages/platform/ui    shared React components (layout, tiles, admin primitives)
packages/apps/<slug>    one package per app
scripts/                deploy, backup, registry generation
data/                   runtime DBs (gitignored)
```

## 2. App contract

Every app package has three entry points. Server code never reaches the browser bundle.

```ts
// @cortex/app-<slug>/meta
export interface AppMeta {
  slug: string;                         // /^[a-z][a-z0-9-]{1,30}$/, unique
  name: Record<Locale, string>;
  description: Record<Locale, string>;
  icon: string;                          // asset path, SVG
  roles: readonly string[];              // always includes 'admin' and 'member'
  access: 'invite' | 'link-phrase';
  aiTasks: Record<string, { tier: TaskTier; description: string }>;
}

// @cortex/app-<slug>/server
export type AppServer = (ctx: AppServerContext) => {
  router: express.Router;                // mounted at /api/a/<slug>
  migrations: readonly Migration[];      // run against the app's own DB
};

export interface AppServerContext {
  meta: AppMeta;
  db: Database;                          // data/apps/<slug>.db
  ai: AppAi;                             // run(task, input) — see §6
  requireRole(role: string): express.RequestHandler;
  users: { lookup(ids: readonly string[]): Promise<PublicUser[]> };
  log: Logger;                           // structured, prefixed with app slug
}

// @cortex/app-<slug>/web
export interface AppWeb {
  routes: RouteObject[];                 // under /<slug>
  adminRoutes: RouteObject[];            // under /<slug>/admin
  locales: Record<Locale, () => Promise<Resources>>;
}
```

Rules:
- An app imports only `@cortex/platform-*` public exports and its own files. No app imports
  another app. Enforced by lint rule (`no-restricted-imports`).
- `AppMeta` is validated with zod at load; an invalid manifest is a load failure.

## 3. Isolation of failures

- **Boot:** host iterates the registry; each app's `meta` validation, migrations and
  `server(ctx)` run inside try/catch. On failure: structured error log, app state
  `unavailable`, tile hidden, `/api/a/<slug>/*` returns 503 with a clear message.
- **Build:** `scripts/build.ts` builds and tests each app package separately. Apps that pass
  are written to a generated `registry.generated.ts` (host + web). The web shell builds from
  that list only. The deploy prints which apps were excluded and why.
- **Runtime:** each app's web routes render inside an error boundary; each app router has its
  own error middleware. One app's thrown error never reaches another app.

## 4. Users and roles

- Better Auth mounted at `/api/auth/*` (before `express.json()`), SQLite in `platform.db`,
  session cookie on `cortex.machineriot.io`.
- **Superadmin:** Better Auth admin plugin role `admin`. Sees every app, creates the app
  organization, assigns app admins (email + password accounts). First superadmin is created by a CLI script
  (`pnpm create:superadmin`), not by an env password.
- **App membership:** one Better Auth organization per app, slug = app slug. Roles: `admin`,
  `member`, plus roles declared in `AppMeta.roles`.
- **Access mode `invite`:** organization plugin invitations. App admins invite by email
  address; the invite link is shown in the admin page for copying (no email sending in v1).
  Sign-up is accepted only with a valid pending invitation.
- **Access mode `link-phrase`:** for apps where users stay anonymous.
  - App admin creates shared links: `share_link(id, app, token_hash, max_uses, uses,
    expires_at, revoked_at)`. The token appears once, in the admin page.
  - Opening a valid link creates an anonymous Better Auth user (anonymous plugin), adds it to
    the app organization as `member`, and issues a 5-word phrase from a locale word list
    (pl, en; >= 2048 words each, ~55 bits).
  - Stored: `phrase_credential(user_id, lookup = HMAC-SHA256(PHRASE_PEPPER, normalized phrase))`.
    The phrase itself is never stored or logged.
  - Restore: user enters the phrase -> lookup -> new session for that user. Rate limit 5 failed
    attempts per IP per 15 min.
  - Implemented as a small Better Auth plugin inside `@cortex/platform-auth`; exact plugin API
    confirmed at implementation.
  - Anonymous users have no access to other apps and no platform-level role.
- **App invites:** `ctx.invites` lets a `link-phrase` app issue single-use invites (a share link
  with `maxUses: 1`) from its own routes. It exists only for link-phrase apps. The token stays
  in the URL fragment, so it never reaches a server log. A new app may set
  `AppWeb.acceptsJoinToken`; the Welcome page then hands the token to the app as `#t=` after
  the join, for new and existing members alike. Apps without the flag (Aporia) are unchanged.
- **Catalogue:** `/api/catalogue` returns apps the user is a member of (superadmin: all, with
  state).
- **Admin shell:** `/<slug>/admin` contains platform panels for every app — Members & invites
  (Shared links for `link-phrase` apps), AI (model per task, budget, usage), Prompts (versions, scenario test) — plus the app's own
  `adminRoutes`.

## 5. Data

- `data/platform.db`: Better Auth tables, `app_state`, `ai_usage`, `ai_budget`,
  `ai_model_override`, `prompt_version`, `share_link`, `phrase_credential`.
- `data/apps/<slug>.db`: owned by the app. Apps store user ids only; names come from
  `ctx.users.lookup`.
- Migrations: centurion convention — `NNNN_description.ts` exporting `id`, `description`,
  `up(db)`; tracked in a `migrations` table per DB; each runs once, in order, at boot.
- SQLite in WAL mode. Backup = WAL checkpoint + gzip copy of every DB file, 7-day / 10-copy
  retention (centurion's `backup-db.sh`, extended to all files).
- User deletion: superadmin action removes the user from `platform.db` and calls each app's
  optional `onUserDeleted(userId)` hook so the app deletes that user's rows.

## 6. AI

- Port centurion's `services/llm/provider.ts`: providers OpenAI, Anthropic, Bedrock, Gemini;
  tiers reasoning / regular / trivial / vision; precedence admin override > env > default.
  The default provider is OpenAI (`AI_PROVIDER` unset means `openai`; changed 2026-12-05, QA-13),
  with `gpt-6.2-astra` / `gpt-6.2-sol` / `gpt-6.2-sol` / `gpt-6.2-sol` for the four tiers
  (trivial moved from `gpt-6-luna` on 2026-12-06: it runs the safety check, which needs the stronger model). The
  Anthropic defaults stay available with `AI_PROVIDER=anthropic` (Opus 5.5 / Sonnet 5.5 /
  Haiku 5.5). The ids live in `packages/platform/ai/src/provider.ts`.
- Overrides are per app and task (`ai_model_override(app, task, provider, model)`), not global.
- `ctx.ai.run(task, input)` steps, in order:
  1. Reject unknown task (not in `AppMeta.aiTasks`).
  2. Budget check: monthly cap per app (`ai_budget`, in USD); over cap → error with message
     "AI budget for <app> reached; an app admin can raise it in Admin → AI".
  3. Safety check on the latest user message (trivial tier, fixed prompt in code). Result:
     `ok` | `crisis`. On `crisis`: no app prompt runs; return a localized crisis response
     with help resources and `flags.crisis = true` so the app can end its session.
  4. Build system prompt: platform safety rules (code) + active app prompt version (DB) +
     task-specific instructions from the app.
  5. Call the model (streaming supported).
  6. Log to `ai_usage`: app, user id, task, provider, model, input/output tokens, cost
     estimate, duration, outcome. Never message text.
- Safety rules (code, tested): no diagnoses or labels; no claims about other people's
  intentions; no predictions; crisis handling as in step 3. App admins cannot disable them.
- Prompt versions: `prompt_version(app, key, version, body, created_by, created_at, active)`.
  Admin can create, compare, activate, roll back. Scenario test runs the draft prompt against
  app-defined sample inputs and shows outputs side by side; it counts against the budget.

## 7. i18n

- i18next + react-i18next, typed via `CustomTypeOptions`. Namespaces: `common` (platform) and
  one per app (`aporia`, …), loaded lazily when the app opens.
- Locales: `pl`, `en`. Detection: user setting > browser > `pl`. Missing key = type error.
- App content (e.g. cards) is data, translated per record in the app DB; not in i18n files.
- Server uses the same resources for crisis responses and error messages.

## 8. Deploy

- Server: `skravki.eu`, directory `~/cortex`, pm2 app `cortex`, own port (default 3101).
- `pnpm deploy` (on server): backup all DBs → `git pull` → `pnpm install --frozen-lockfile` →
  `scripts/build.ts` (per-app, tolerant) → pm2 restart → health check `GET /api/health`.
- `pnpm deploy:remote`: `ssh <host> 'cd cortex && pnpm deploy'`.
- HTTPS for `cortex.machineriot.io`: add an entry to whatever proxy fronts centurion; to be
  checked read-only on the server during implementation. DNS record needed.
- Secrets in `.env` on the server only; `.env.example` lists names without values.

## 9. Testing

- Vitest, run with `pnpm test` in each package.
- Unit: manifest validation, migration runner, budget check, safety-guard routing (crisis vs
  ok, with the model mocked), prompt version activation, role guards, phrase normalization and lookup, share-link limits (max uses, expiry, revoked),
  restore rate limit.
- Integration: boot host with a fixture registry of two apps, one of which throws in
  `server(ctx)`; assert the healthy app serves requests and the broken one returns 503 and is
  absent from the catalogue.
- Web: catalogue renders only member apps; app error boundary contains a thrown route.

## Open items (resolved during implementation, not design)

- Which proxy fronts centurion on `skravki.eu` (read-only check).
- Free port on the server.
- Generate `PHRASE_PEPPER` on the server. Losing it invalidates every phrase, so it is backed
  up outside the repo.
