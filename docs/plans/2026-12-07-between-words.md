# Between words Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship the `between` app: two people tell their side of a conflict to an AI interviewer separately. The AI steers each side's questions from a hidden case file and never leaks the other side. On mutual "I have said it", both see one neutral story plus both transcripts.

**Architecture:** A new cortex app package `@cortex/app-between`, built like `@cortex/app-aporia`: Express router, SQLite migrations, React pages, and AI calls through `ctx.ai.run`. Two small platform additions:
1. App-issued single-use invite links, as `ctx.invites` (Task 1).
2. A join page that hands the token to apps that opt in (Task 2).

Pure modules hold the rules: the case-file schema and projection, the leak guard, and the read rule. The routes only wire them together.

**Tech Stack:** pnpm workspaces, TypeScript (strict, no `any`), Express 5, better-sqlite3, zod 3, React 18, TanStack Query 5, react-router 6, react-i18next, Tailwind, Vitest 2, supertest, @testing-library/react.

**Spec:** `docs/specs/2026-12-07-between-words-design.md` (approved 2026-12-07). Read it before any task.

## Global Constraints

**Process:**
- **Branch:** `feat/between-words`, created from `main`. Never commit to `main`.
- **Packages:** pnpm only, never npx. Run a package's tests with `pnpm -F <package> test` and types with `pnpm -F <package> typecheck`.
- **TDD:** write the failing test first and watch it fail, then write code.
- **Commits:** conventional commits. No `Co-Authored-By`, no AI attribution.
- **Never commit:** `docs/source/`.
- **Never run without the owner's yes in chat:** push, deploy, or `pnpm ai:live-check`.

**Code:**
- **TypeScript:** no `any` and no `as any`. Validate request bodies with zod at the route boundary.
- **Errors:** every message is actionable and includes a remediation hint. Never swallow an error silently.
- **Comments:** only for non-obvious intent. No TODO without an owner and a date.
- **Locales:** `pl` and `en` must have identical keys. Every `meta.aiTasks` entry needs `aiTasks.<task>.label` and `.description` in both.

**UI and privacy:**
- **Mobile-first:** 375×812 viewport, touch targets ≥44 px (`min-h-11`), body text ≥16 px, no horizontal scroll.
- **Admin screens:** neutral stone colours, no app theme.
- **Read rule:** a user reads the other side's messages, story or case-file-derived data only when that round is `revealed`.
- **Admins:** see counts and costs only. No route returns discussion content to an admin.
- **Logs:** never log message text, topic text, invite tokens or phrases.

## Review Focus

1. **Own invite link.** A opens their own invite link while signed in. Expected: "This is your own invitation; send it to the other person." A must not become side `b`. Pinned in Task 5 (`claimInvite` rejects the creator) and Task 7 (route).
2. **Simultaneous "done".** Both sides press "I have said it" at the same moment. Expected: the round moves to `revealing` exactly once, and the story is generated once. Pinned in Task 5 (the state change is a conditional `UPDATE … WHERE state = 'active'`) and Task 6 (`ensureStory` keeps one in-flight promise per round).
3. **Story fails, then a reload.** Expected: the page still says "the story is being written". It retries on its own up to 3 times, then shows a stable error and never loops. Pinned in Task 6 (`story_attempts`) and Task 7 (GET triggers `ensureStory` only below the cap).
4. **A participant deletes their account mid-discussion.** Expected: the other side sees `closed`. The deleted person's messages, every case file and every story of that discussion are gone. The remaining person's own messages stay. Pinned in Task 5 (`deleteUserData`).
5. **Writing after "done", or into a closed or blocked round.** Expected: 409 with a clear code, and nothing is stored. Pinned in Task 5 (`addUserMessage` guards).

---

## File Structure

```
packages/platform/server/src/types.ts                 MODIFY  AppInvites + ctx.invites
packages/platform/auth/src/phrase/share-links.ts      MODIFY  shareLinkIdForToken()
apps/host/src/share-link-url.ts                       CREATE  one URL builder for admin + apps
apps/host/src/context.ts                              MODIFY  build ctx.invites
apps/host/src/loader.ts, create-host.ts               MODIFY  pass invite deps through
apps/host/src/routes/admin.ts                         MODIFY  use share-link-url.ts
apps/host/test/fixtures.ts, host.test.ts              MODIFY  invite routes + tests
packages/apps/aporia/test/route-helpers.ts            MODIFY  stub ctx.invites
packages/platform/ui/src/types.ts                     MODIFY  AppWeb.acceptsJoinToken
apps/web/src/pages/Welcome.tsx, test/welcome.test.tsx MODIFY  hand token to opted-in apps

packages/apps/between/
  package.json, tsconfig.json, vitest.config.ts
  public/icon.svg
  src/meta.ts
  src/server/index.ts            AppServer: routers, migrations, prompts, scenarios, onUserDeleted
  src/server/migrations/         0001_schema.ts, index.ts
  src/server/types.ts            Side, states, row types, DiscussionError
  src/server/casefile.ts         zod schema, empty file, projection for one side, merge helpers
  src/server/leak-guard.ts       5-word overlap + attribution phrases
  src/server/discussions.ts      all DB state changes + the read rule (no AI)
  src/server/prompts.ts          default prompt bodies + neutrality preamble + fallback questions
  src/server/interview.ts        one interview turn: ai.run + leak guard + fallback
  src/server/casefile-update.ts  serialized background case-file updates + safety signals
  src/server/story.ts            story schema, ensureStory with attempts cap
  src/server/topic.ts            neutral topic suggestion
  src/server/scenarios.ts        6 scripted conflicts for Admin → Prompts scenario test
  src/server/routes.ts           user API
  src/server/admin-routes.ts     counts only
  src/web/index.tsx, api.ts, between.css
  src/web/locales/pl.ts, en.ts
  src/web/pages/Home.tsx, NewDiscussion.tsx, DiscussionPage.tsx
  src/web/components/Talk.tsx, Reveal.tsx, DoneButton.tsx, InviteBox.tsx, SupportPanel.tsx, StatusLine.tsx
  src/web/admin/StatsAdmin.tsx
  test/...                       mirrors src
apps/host/package.json, apps/web/package.json         MODIFY  depend on @cortex/app-between
apps/host/src/registry.generated.ts, apps/web/src/registry.generated.ts  REGENERATED by pnpm build
```

---

### Task 1: Platform: app-issued single-use invites (`ctx.invites`)

Apps get a way to create a single-use platform share link, find which link a token belongs to, and revoke it. The token itself never reaches the app's DB.

**Files:**
- Modify: `packages/platform/auth/src/phrase/share-links.ts` (add `shareLinkIdForToken`)
- Test: `packages/platform/auth/test/share-links.test.ts` (add cases; create the file if absent, following the package's existing test setup)
- Modify: `packages/platform/server/src/types.ts`
- Create: `apps/host/src/share-link-url.ts`
- Modify: `apps/host/src/routes/admin.ts:82` (use the new helper), `apps/host/src/context.ts`, `apps/host/src/loader.ts`, `apps/host/src/create-host.ts`
- Modify: `apps/host/test/fixtures.ts`, `apps/host/test/host.test.ts`
- Modify: `packages/apps/aporia/test/route-helpers.ts` (stub `invites`)

**Interfaces:**
- Produces, in `@cortex/platform-server`:
  ```ts
  export interface AppInvites {
    /** Single-use share link into this app; link-phrase apps only. */
    create(input: { label: string; expiresAt: Date; createdBy: string }): { id: string; url: string };
    /** URL of an active invite created by this app, or null (used, expired, revoked, other app, undecryptable). */
    url(id: string): string | null;
    /** Share-link id for a raw token, if it belongs to this app (any state); never counts as a use. */
    idForToken(token: string): string | null;
    /** Idempotent. */
    revoke(id: string): void;
  }
  // AppServerContext gains:  invites: AppInvites;
  ```
- Produces, in `@cortex/platform-auth`: `shareLinkIdForToken(db: Db, app: string, token: string): string | null`.

- [ ] **Step 1: Failing test for `shareLinkIdForToken`**

```ts
it('finds the link id of a token only within its own app', () => {
  const key = deriveShareLinkKey('test-secret-test-secret-test-secret');
  const { id, token } = createShareLink(db, { app: 'between', label: 'x', maxUses: 1, expiresAt: null, createdBy: 'u1' }, key);
  expect(shareLinkIdForToken(db, 'between', token)).toBe(id);
  expect(shareLinkIdForToken(db, 'aporia', token)).toBeNull();
  expect(shareLinkIdForToken(db, 'between', 'not-a-token')).toBeNull();
});
```

- [ ] **Step 2: Run it**

Run: `pnpm -F @cortex/platform-auth test`. Expected: FAIL with `shareLinkIdForToken is not a function` (or a TS import error).

- [ ] **Step 3: Implement in `share-links.ts`**

```ts
export function shareLinkIdForToken(db: Db, app: string, token: string): string | null {
  const v = db.prepare('SELECT id FROM share_link WHERE token_hash = ? AND app = ?').pluck().get(hashToken(token), app);
  return typeof v === 'string' ? v : null;
}
```

`share-links.ts` is already re-exported from `src/index.ts` with `export *`. Run the tests again. Expected: PASS.

- [ ] **Step 4: Types in `packages/platform/server/src/types.ts`**

Add `AppInvites`, exactly as in Interfaces, and add `invites: AppInvites;` to `AppServerContext`.

- [ ] **Step 5: One URL builder in the host**

`apps/host/src/share-link-url.ts`:

```ts
/** Token goes in the fragment, so it never reaches server logs. */
export const shareLinkUrl = (baseURL: string, slug: string, token: string): string =>
  `${baseURL.replace(/\/$/, '')}/${slug}/welcome#t=${token}`;
```

In `routes/admin.ts`, replace the local `shareLinkUrl` (line 82) with calls to `shareLinkUrl(deps.baseURL, slug, token)`.

- [ ] **Step 6: Failing host test**

In `apps/host/test/fixtures.ts`, add these routes to `goodModule`'s router:

```ts
router.post('/invite', ctx.requireRole('member'), (_req, res) => {
  const inv = ctx.invites.create({ label: 'fixture invite', expiresAt: new Date(Date.now() + 86_400_000), createdBy: ctx.currentUser(res).id });
  res.json(inv);
});
router.get('/invite/:id', ctx.requireRole('member'), (req, res) => { res.json({ url: ctx.invites.url(String(req.params['id'])) }); });
router.post('/invite-id', ctx.requireRole('member'), (req, res) => { res.json({ id: ctx.invites.idForToken(String(req.body.token)) }); });
router.delete('/invite/:id', ctx.requireRole('member'), (req, res) => { ctx.invites.revoke(String(req.params['id'])); res.status(204).end(); });
```

In `host.test.ts`, add a `describe('app invites')` that signs in as a `good` member the same way the existing `/ping` tests do, then checks:
- `POST /api/a/good/invite` returns `url` matching `^https?://[^/]+/good/welcome#t=[A-Za-z0-9_-]{20,}$`.
- `POST /api/a/good/invite-id` with the token taken from that URL returns the same `id`.
- `GET /api/a/good/invite/:id` returns the same `url`.
- After `DELETE /api/a/good/invite/:id`, `GET` returns `{ url: null }`, and a second `DELETE` still returns 204.
- `POST /api/auth/phrase/join` with the token after revoke fails with code `link-revoked`.
- On the `other` app (access `invite`), `POST /api/a/other/invite` returns 500 with code `app-error`. Also assert that the host log line holds `invites are for link-phrase apps`. If capturing logs is awkward in this file, test that `buildContext(...).invites.create` throws that message directly.

Run: `pnpm -F @cortex/host test`. Expected: FAIL, because `ctx.invites` is undefined.

- [ ] **Step 7: Build `ctx.invites` in `apps/host/src/context.ts`**

Change the signature to `buildContext(meta, appDb, platformDb, callModel, links: { shareLinkKey: Buffer; baseURL: string })` and add:

```ts
const invites: AppInvites = {
  create: ({ label, expiresAt, createdBy }) => {
    if (meta.access !== 'link-phrase') throw new Error(`${meta.slug}: invites are for link-phrase apps; this app uses "${meta.access}" access.`);
    const { id, token } = createShareLink(platformDb, { app: meta.slug, label, maxUses: 1, expiresAt, createdBy }, links.shareLinkKey);
    return { id, url: shareLinkUrl(links.baseURL, meta.slug, token) };
  },
  url: (id) => {
    const token = revealShareLinkToken(platformDb, links.shareLinkKey, meta.slug, id);
    return token === null ? null : shareLinkUrl(links.baseURL, meta.slug, token);
  },
  idForToken: (token) => shareLinkIdForToken(platformDb, meta.slug, token),
  revoke: (id) => {
    platformDb.prepare('UPDATE share_link SET revoked_at = ? WHERE id = ? AND app = ? AND revoked_at IS NULL').run(new Date().toISOString(), id, meta.slug);
  },
};
```

Then:
- Return `invites` in the context object.
- `loader.ts`: `loadApps(registry, platformDb, dataDir, callModel, links)` passes `links` on to `buildContext`.
- `create-host.ts`: call `loadApps(..., deps.callModel, { shareLinkKey: deps.shareLinkKey, baseURL: deps.baseURL })`.

`revoke` uses its own `UPDATE` rather than `revokeShareLink`, because that function throws when the link is already revoked, and `revoke` must be idempotent.

- [ ] **Step 8: Keep Aporia compiling**

In `packages/apps/aporia/test/route-helpers.ts`, add this to the `ctx` object:

```ts
invites: { create: () => { throw new Error('aporia does not create invites'); }, url: () => null, idForToken: () => null, revoke: () => {} },
```

- [ ] **Step 9: Run everything touched**

Run: `pnpm -F @cortex/platform-auth test && pnpm -F @cortex/host test && pnpm -F @cortex/app-aporia test && pnpm -r typecheck`. Expected: all PASS.

- [ ] **Step 10: Commit**

```bash
git add packages/platform/auth packages/platform/server apps/host packages/apps/aporia/test/route-helpers.ts
git commit -m "feat(platform): let link-phrase apps issue single-use invite links"
```

---

### Task 2: Platform web: hand the join token to apps that opt in

After joining (or when already joined), the Welcome page sends the user to `/<slug>#t=<token>`, but only if the app's `AppWeb.acceptsJoinToken` is `true`. Other apps keep today's behaviour exactly.

**Files:**
- Modify: `packages/platform/ui/src/types.ts` (`acceptsJoinToken?: boolean` on `AppWeb`)
- Modify: `apps/web/src/pages/Welcome.tsx`
- Test: `apps/web/test/welcome.test.tsx`

**Interfaces:**
- Produces: `AppWeb.acceptsJoinToken?: boolean`. Contract: an opted-in app reads `#t=` at its index route, removes it from the URL, and claims it.

- [ ] **Step 1: Failing tests** (add to `describe('Welcome')`, reusing `renderWelcome`)

```tsx
const optedIn = { demo: async () => ({ default: { routes: [], adminRoutes: [], locales: { pl: async () => ({}), en: async () => ({}) }, acceptsJoinToken: true } satisfies AppWeb }) };

it('hands the token to an app that accepts it after the phrase is confirmed', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ phrase: 'alfa-beta-gamma-delta-omega', app: 'demo' }), { status: 200, headers: { 'content-type': 'application/json' } })));
  renderWelcome('/demo/welcome#t=tok12345', null, optedIn);
  fireEvent.change(await screen.findByRole('textbox'), { target: { value: 'omega' } });
  fireEvent.click(screen.getByRole('button'));
  await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/demo#t=tok12345'));
});

it('hands the token over when the user already joined the app', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ code: 'already-joined', message: 'x' }), { status: 409, headers: { 'content-type': 'application/json' } })));
  renderWelcome('/demo/welcome#t=tok12345', { isAnonymous: true }, optedIn);
  await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/demo#t=tok12345'));
});

it('never puts the token in the URL for apps that did not opt in', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ code: 'already-joined', message: 'x' }), { status: 409, headers: { 'content-type': 'application/json' } })));
  renderWelcome('/demo/welcome#t=tok12345', { isAnonymous: true });
  await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/demo'));
});
```

Adjust the fetch stubs to match the way the existing tests in this file stub `apiFetch`, if they do it differently. The assertions stay as written.

Run: `pnpm -F @cortex/web test -- welcome`. Expected: the first two FAIL (path is `/demo`).

- [ ] **Step 2: Implement in `Welcome.tsx`**

1. Add `const tokenRef = useRef<string | null>(null);` and set `tokenRef.current = token` at the start of `redeem(token)`.
2. Add one helper that loads the app module before navigating, so the opt-in flag is always known:

   ```ts
   async function goToApp(s: string) {
     const mod = await (apps[s]?.() ?? Promise.resolve(null)).catch(() => null);
     const token = tokenRef.current;
     nav(mod?.default.acceptsJoinToken === true && token ? { pathname: `/${s}`, hash: `t=${token}` } : `/${s}`, { replace: true });
   }
   ```

3. In the `already-joined` branch, replace `nav(\`/${slug}\`, { replace: true })` with `void goToApp(slug)`.
4. In `confirm`, replace `nav(\`/${noticeSlug}\`, { replace: true })` with `await goToApp(noticeSlug)`.

Run the tests again. Expected: all of `welcome.test.tsx` PASSES, including the old StrictMode and token-stripping tests.

- [ ] **Step 3: Typecheck and commit**

Run: `pnpm -F @cortex/web typecheck && pnpm -F @cortex/platform-ui typecheck`.

```bash
git add packages/platform/ui/src/types.ts apps/web/src/pages/Welcome.tsx apps/web/test/welcome.test.tsx
git commit -m "feat(web): pass the join token to apps that claim it"
```

---

### Task 3: App scaffold: package, meta, schema, registry

**Files:**
- Create: `packages/apps/between/package.json`, `tsconfig.json`, `vitest.config.ts`, `public/icon.svg`, `src/meta.ts`, `src/server/index.ts`, `src/server/types.ts`, `src/server/migrations/0001_schema.ts`, `src/server/migrations/index.ts`, `src/web/index.tsx`, `src/web/locales/pl.ts`, `src/web/locales/en.ts`
- Create: `packages/apps/between/test/schema.test.ts`, `test/helpers.ts`, `test/web/locales.test.ts`
- Modify: `apps/host/package.json`, `apps/web/package.json` (add `"@cortex/app-between": "workspace:*"` next to aporia)
- Regenerate: both `registry.generated.ts` files by running `pnpm build`

**Interfaces (produces, `src/server/types.ts`):**

```ts
import type { Locale } from '@cortex/platform-core';
export const SIDES = ['a', 'b'] as const;
export type Side = (typeof SIDES)[number];
export const other = (s: Side): Side => (s === 'a' ? 'b' : 'a');
export type DiscussionState = 'waiting' | 'active' | 'closed';
export type RoundState = 'active' | 'revealing' | 'revealed' | 'blocked';
export type SideStatus = 'invited' | 'joined' | 'talking' | 'done';
export type SafetyKind = 'crisis' | 'violence' | 'threat' | 'control' | 'fear';
export const AI_TURN_CAP = 40;
export const INVITE_DAYS = 7;
export const STORY_MAX_ATTEMPTS = 3;
export const MESSAGE_MAX = 4000;
export const TOPIC_MAX = 200;

export type DiscussionErrorCode =
  | 'not-found' | 'invalid' | 'closed' | 'blocked' | 'not-active' | 'done' | 'not-done' | 'turn-cap' | 'closing-first'
  | 'invite-invalid' | 'invite-used' | 'invite-expired' | 'invite-own' | 'already-in' | 'no-next-round';
export class DiscussionError extends Error {
  constructor(readonly code: DiscussionErrorCode, message: string) { super(message); this.name = 'DiscussionError'; }
}
export interface Participant { userId: string; side: Side; locale: Locale }
```

- [ ] **Step 1: Package files**

`package.json`: copy `packages/apps/aporia/package.json`, then:
- set `name` to `@cortex/app-between`
- drop `@fontsource/lato`
- keep the same `exports`, `scripts`, dependencies and devDependencies

`tsconfig.json` and `vitest.config.ts`: identical to Aporia's.

`public/icon.svg`: a 64×64 SVG of two speech bubbles that overlap a little:
- one with a stone outline (`#57534e`)
- one with a muted teal outline (`#0f766e`)
- no text

- [ ] **Step 2: Failing schema test** (`test/schema.test.ts`)

```ts
import { expect, it } from 'vitest';
import { parseAppMeta } from '@cortex/platform-core';
import { meta } from '../src/meta';
import { freshDb } from './helpers';

it('declares a valid link-phrase app with the four AI tasks', () => {
  const m = parseAppMeta(meta);
  expect(m.slug).toBe('between');
  expect(m.access).toBe('link-phrase');
  expect(m.aiTasks).toMatchObject({
    interview: { tier: 'reasoning' }, casefile: { tier: 'regular' }, story: { tier: 'reasoning' }, topic: { tier: 'regular' },
  });
});

it('creates every table of the spec', () => {
  const db = freshDb();
  const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").pluck().all();
  expect(tables).toEqual(expect.arrayContaining(['case_file', 'discussion', 'invite', 'message', 'participant', 'round', 'safety_flag', 'side_state']));
});

it('refuses a third side and a duplicate participant', () => {
  const db = freshDb();
  db.prepare("INSERT INTO discussion (id, topic, created_by, state, created_at) VALUES ('d', 't', 'u1', 'waiting', 'x')").run();
  db.prepare("INSERT INTO participant (discussion_id, user_id, side, locale, joined_at) VALUES ('d', 'u1', 'a', 'pl', 'x')").run();
  expect(() => db.prepare("INSERT INTO participant (discussion_id, user_id, side, locale, joined_at) VALUES ('d', 'u2', 'c', 'pl', 'x')").run()).toThrow();
  expect(() => db.prepare("INSERT INTO participant (discussion_id, user_id, side, locale, joined_at) VALUES ('d', 'u1', 'b', 'pl', 'x')").run()).toThrow();
});
```

`test/helpers.ts`:

```ts
import { openDb, runMigrations, type Db } from '@cortex/platform-db';
import { migrations } from '../src/server/migrations';
export function freshDb(): Db { const db = openDb(':memory:'); runMigrations(db, migrations); return db; }
```

Run: `pnpm install && pnpm -F @cortex/app-between test`. Expected: FAIL (modules missing).

- [ ] **Step 3: `src/meta.ts`**

```ts
import { parseAppMeta } from '@cortex/platform-core';

export const meta = {
  slug: 'between',
  name: { pl: 'Między słowami', en: 'Between words' },
  description: {
    pl: 'Dwie perspektywy, jedna historia. Każde z was opowiada osobno; ujawniacie się razem.',
    en: 'Two perspectives, one story. Each of you tells it alone; you reveal it together.',
  },
  icon: '/apps/between/icon.svg',
  roles: ['admin', 'member'],
  access: 'link-phrase',
  aiTasks: {
    interview: { tier: 'reasoning', description: 'Asks one side the next question' },
    casefile: { tier: 'regular', description: 'Updates the hidden case file after each answer' },
    story: { tier: 'reasoning', description: 'Writes the shared story at the reveal' },
    topic: { tier: 'regular', description: 'Suggests a neutral wording of the topic' },
  },
} as const;

export const META = parseAppMeta(meta);
```

- [ ] **Step 4: `src/server/migrations/0001_schema.ts`**

```ts
import type { Migration } from '@cortex/platform-db';

export const m0001: Migration = {
  id: '0001',
  description: 'discussions, rounds, messages, case files, safety flags',
  up: (db) => db.exec(`
    CREATE TABLE discussion (
      id TEXT PRIMARY KEY, topic TEXT NOT NULL, created_by TEXT NOT NULL,
      state TEXT NOT NULL CHECK (state IN ('waiting','active','closed')),
      blocked_at TEXT, closed_by TEXT, closed_at TEXT, created_at TEXT NOT NULL);
    CREATE TABLE participant (
      discussion_id TEXT NOT NULL REFERENCES discussion(id) ON DELETE CASCADE, user_id TEXT NOT NULL,
      side TEXT NOT NULL CHECK (side IN ('a','b')), locale TEXT NOT NULL CHECK (locale IN ('pl','en')), joined_at TEXT NOT NULL,
      PRIMARY KEY (discussion_id, side), UNIQUE (discussion_id, user_id));
    CREATE INDEX participant_user ON participant(user_id);
    CREATE TABLE invite (
      id TEXT PRIMARY KEY, discussion_id TEXT NOT NULL REFERENCES discussion(id) ON DELETE CASCADE,
      expires_at TEXT NOT NULL, used_at TEXT, used_by TEXT, revoked_at TEXT, created_at TEXT NOT NULL);
    CREATE TABLE round (
      id TEXT PRIMARY KEY, discussion_id TEXT NOT NULL REFERENCES discussion(id) ON DELETE CASCADE, n INTEGER NOT NULL,
      state TEXT NOT NULL CHECK (state IN ('active','revealing','revealed','blocked')),
      story_json TEXT, story_attempts INTEGER NOT NULL DEFAULT 0, revealed_at TEXT, created_at TEXT NOT NULL,
      UNIQUE (discussion_id, n));
    CREATE TABLE message (
      id INTEGER PRIMARY KEY, round_id TEXT NOT NULL REFERENCES round(id) ON DELETE CASCADE,
      side TEXT NOT NULL CHECK (side IN ('a','b')), role TEXT NOT NULL CHECK (role IN ('user','assistant')),
      text TEXT NOT NULL, created_at TEXT NOT NULL);
    CREATE INDEX message_round ON message(round_id, side, id);
    CREATE TABLE side_state (
      round_id TEXT NOT NULL REFERENCES round(id) ON DELETE CASCADE, side TEXT NOT NULL CHECK (side IN ('a','b')),
      closing_asked_at TEXT, done_at TEXT, PRIMARY KEY (round_id, side));
    CREATE TABLE case_file (
      round_id TEXT PRIMARY KEY REFERENCES round(id) ON DELETE CASCADE, json TEXT NOT NULL, version INTEGER NOT NULL, updated_at TEXT NOT NULL);
    CREATE TABLE safety_flag (
      id INTEGER PRIMARY KEY, round_id TEXT NOT NULL REFERENCES round(id) ON DELETE CASCADE, side TEXT NOT NULL CHECK (side IN ('a','b')),
      kind TEXT NOT NULL CHECK (kind IN ('crisis','violence','threat','control','fear')), created_at TEXT NOT NULL);
  `),
};
```

`migrations/index.ts`: `export const migrations: readonly Migration[] = [m0001];`

Ruling recorded here, because the spec's `side_done` table is too small: the table is named `side_state` and also stores `closing_asked_at`, since §1 step 4 needs the closing question tracked per side. `discussion.blocked_at` implements "blocked permanently, including future rounds" (§5).

- [ ] **Step 5: Minimal server and web entry, plus locales**

`src/server/index.ts`, for now:

```ts
import { Router } from 'express';
import type { AppServer } from '@cortex/platform-server';
import { migrations } from './migrations';
export { meta } from '../meta';
export const server: AppServer = () => ({ router: Router(), migrations });
```

`src/web/index.tsx`, for now:

```tsx
import type { AppWeb } from '@cortex/platform-ui';
const appWeb: AppWeb = {
  routes: [], adminRoutes: [],
  locales: { pl: () => import('./locales/pl').then((m) => m.betweenPl), en: () => import('./locales/en').then((m) => m.betweenEn) },
  acceptsJoinToken: true,
  brand: 'Między słowami',
};
export default appWeb;
```

`locales/pl.ts` exports `betweenPl`, and `locales/en.ts` exports `betweenEn`. Each starts with only the `aiTasks` block:
- pl:
  - interview: label "Rozmowa", description "Zadaje jednej stronie kolejne pytanie."
  - casefile: label "Akta sprawy", description "Po każdej odpowiedzi aktualizuje ukryte akta."
  - story: label "Historia", description "Przy ujawnieniu pisze wspólną historię."
  - topic: label "Temat", description "Proponuje neutralne brzmienie tematu."
- en:
  - interview: label "Interview", description "Asks one side the next question."
  - casefile: label "Case file", description "Updates the hidden case file after each answer."
  - story: label "Story", description "Writes the shared story at the reveal."
  - topic: label "Topic", description "Suggests a neutral wording of the topic."

`test/web/locales.test.ts`: copy Aporia's identical-keys and AI-task-labels tests (`packages/apps/aporia/test/web/locales.test.ts:20-32`), switching to the `between` namespace and objects.

- [ ] **Step 6: Wire into host and web, then regenerate the registries**

Add `"@cortex/app-between": "workspace:*"` to the dependencies of `apps/host/package.json` and `apps/web/package.json`. Then run:

```bash
pnpm install
pnpm build
```

Expected: both `registry.generated.ts` files list `between`, and `apps/web/public/apps/between/icon.svg` exists. If `apps/web/public/apps` is git-ignored, don't add it. Check with `git status`.

- [ ] **Step 7: Run and commit**

Run: `pnpm -F @cortex/app-between test && pnpm -r typecheck`. Expected: PASS.

```bash
git add packages/apps/between apps/host/package.json apps/web/package.json apps/host/src/registry.generated.ts apps/web/src/registry.generated.ts pnpm-lock.yaml
git commit -m "feat(between): scaffold the app package, schema and registry entry"
```

---

### Task 4: Case file and leak guard (pure modules)

**Files:**
- Create: `packages/apps/between/src/server/casefile.ts`, `src/server/leak-guard.ts`
- Test: `test/casefile.test.ts`, `test/leak-guard.test.ts`

**Interfaces (produces):**
- `CaseFileSchema` (zod), `type CaseFile = z.infer<typeof CaseFileSchema>`
- `emptyCaseFile(): CaseFile`
- `parseCaseFile(text: string): CaseFile | null`: accepts raw model text, strips a ```json fence, and returns null when the JSON or the schema is invalid.
- `projectForSide(cf: CaseFile, side: Side): { areas: string[] }`: only `openAreas` for that side. Nothing else leaves.
- `normalizeWords(text: string): string[]`
- `sharesRun(candidate: string, others: readonly string[], n?: number): boolean` (default `n = 5`)
- `hasAttribution(candidate: string): boolean`
- `isLeak(candidate: string, otherSideTexts: readonly string[]): boolean`

- [ ] **Step 1: Failing tests**

`test/casefile.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { emptyCaseFile, parseCaseFile, projectForSide, type CaseFile } from '../src/server/casefile';

const full: CaseFile = {
  version: 3,
  events: [{ id: 'e1', summary: 'Christmas plans were set', when: 'November', versions: [{ side: 'a', facts: 'A booked the trip' }, { side: 'b', facts: 'B learned from a friend' }], agreement: 'differs' }],
  interpretations: [{ side: 'b', eventId: 'e1', gist: 'thinks it was done behind her back' }],
  feelings: [{ side: 'b', eventId: 'e1', feeling: 'left out' }, { side: 'a', feeling: 'pressured' }],
  openAreas: [{ forSide: 'a', area: 'how and when the trip was discussed before booking' }, { forSide: 'b', area: 'what was said about the holidays in October' }],
  safetySignals: [],
};

describe('case file', () => {
  it('parses fenced JSON from a model and rejects broken output', () => {
    expect(parseCaseFile('```json\n' + JSON.stringify(full) + '\n```')).toEqual(full);
    expect(parseCaseFile('{"version": "x"}')).toBeNull();
    expect(parseCaseFile('not json')).toBeNull();
  });

  it('rejects a version without facts and an unknown side', () => {
    const bad = { ...full, events: [{ ...full.events[0], versions: [{ side: 'c', facts: '' }] }] };
    expect(parseCaseFile(JSON.stringify(bad))).toBeNull();
  });

  it('starts empty at version 0', () => {
    expect(emptyCaseFile()).toEqual({ version: 0, events: [], interpretations: [], feelings: [], openAreas: [], safetySignals: [] });
  });

  it('projects only neutral areas for the asking side, never the other side', () => {
    const p = projectForSide(full, 'a');
    expect(p).toEqual({ areas: ['how and when the trip was discussed before booking'] });
    expect(JSON.stringify(p)).not.toMatch(/friend|behind her back|left out|October/);
  });
});
```

`test/leak-guard.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { hasAttribution, isLeak, normalizeWords, sharesRun } from '../src/server/leak-guard';

describe('leak guard', () => {
  it('normalizes case, punctuation and Polish diacritics', () => {
    expect(normalizeWords('Zażółć, GĘŚLĄ jaźń!')).toEqual(['zazolc', 'gesla', 'jazn']);
  });
  it('flags 5 shared consecutive words, not 4', () => {
    const other = ['He never asks me before he books anything'];
    expect(sharesRun('Did you ever ask before he books anything big?', other)).toBe(false);
    expect(sharesRun('Is it true that he never asks me before booking?', other)).toBe(true);
  });
  it('matches across diacritics and punctuation', () => {
    expect(sharesRun('Czy on nigdy nie pyta mnie o zdanie?', ['on NIGDY nie pyta, mnie o nic'])).toBe(true);
  });
  it('flags attribution phrases in pl and en', () => {
    for (const q of ['Your partner said you forgot.', 'They told me it was late.', 'Twój partner powiedział, że…', 'Druga strona mówi coś innego.', 'Według drugiej osoby było inaczej.']) {
      expect(hasAttribution(q)).toBe(true);
    }
    expect(hasAttribution('What happened next, step by step?')).toBe(false);
  });
  it('isLeak combines both checks', () => {
    expect(isLeak('What happened next?', ['I left at nine'])).toBe(false);
    expect(isLeak('Your partner says you left.', [])).toBe(true);
  });
});
```

Run: `pnpm -F @cortex/app-between test`. Expected: FAIL (modules missing).

- [ ] **Step 2: `src/server/casefile.ts`**

```ts
import { z } from 'zod';
import type { Side } from './types';

const SideSchema = z.enum(['a', 'b']);
const Text = z.string().trim().min(1).max(600);

export const CaseFileSchema = z.object({
  version: z.number().int().min(0),
  events: z.array(z.object({
    id: z.string().min(1).max(40),
    summary: Text,
    when: Text.optional(),
    versions: z.array(z.object({ side: SideSchema, facts: Text })).max(2),
    agreement: z.enum(['same', 'differs', 'one-sided']),
  })).max(60),
  interpretations: z.array(z.object({ side: SideSchema, eventId: z.string().optional(), gist: Text })).max(120),
  feelings: z.array(z.object({ side: SideSchema, eventId: z.string().optional(), feeling: Text })).max(120),
  openAreas: z.array(z.object({ forSide: SideSchema, area: Text })).max(20),
  safetySignals: z.array(z.object({ side: SideSchema, kind: z.enum(['violence', 'threat', 'control', 'fear']) })).max(20),
}).strict();
export type CaseFile = z.infer<typeof CaseFileSchema>;

export const emptyCaseFile = (): CaseFile => ({ version: 0, events: [], interpretations: [], feelings: [], openAreas: [], safetySignals: [] });

export function parseCaseFile(text: string): CaseFile | null {
  const body = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  let raw: unknown;
  try { raw = JSON.parse(body); } catch { return null; }
  const r = CaseFileSchema.safeParse(raw);
  return r.success ? r.data : null;
}

/** The only view of the case file an interviewer ever gets: neutral areas for its own side. */
export function projectForSide(cf: CaseFile, side: Side): { areas: string[] } {
  return { areas: cf.openAreas.filter((a) => a.forSide === side).map((a) => a.area) };
}
```

- [ ] **Step 3: `src/server/leak-guard.ts`**

```ts
const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').replace(/[łŁ]/g, 'l').toLowerCase();

export function normalizeWords(text: string): string[] {
  return fold(text).split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 0);
}

export function sharesRun(candidate: string, others: readonly string[], n = 5): boolean {
  const words = normalizeWords(candidate);
  if (words.length < n) return false;
  const grams = new Set<string>();
  for (const o of others) {
    const ow = normalizeWords(o);
    for (let i = 0; i + n <= ow.length; i++) grams.add(ow.slice(i, i + n).join(' '));
  }
  for (let i = 0; i + n <= words.length; i++) if (grams.has(words.slice(i, i + n).join(' '))) return true;
  return false;
}

// Folded (no diacritics, lower case); matched against the folded, space-joined question.
const ATTRIBUTION = [
  'your partner said', 'your partner says', 'they told me', 'they said', 'the other person said', 'the other side says', 'according to the other',
  'twoj partner powiedzial', 'twoja partnerka powiedziala', 'partner mowi', 'partnerka mowi', 'druga strona mowi', 'druga strona powiedziala',
  'druga osoba mowi', 'wedlug drugiej osoby', 'wedlug drugiej strony', 'on twierdzi', 'ona twierdzi', 'powiedzial mi', 'powiedziala mi',
];

export function hasAttribution(candidate: string): boolean {
  const joined = ` ${normalizeWords(candidate).join(' ')} `;
  return ATTRIBUTION.some((p) => joined.includes(` ${p} `));
}

export const isLeak = (candidate: string, otherSideTexts: readonly string[]): boolean =>
  hasAttribution(candidate) || sharesRun(candidate, otherSideTexts);
```

Run the tests again. Expected: PASS. If the `'Twój partner powiedział, że…'` case fails because of the trailing `że`, check that `' twoj partner powiedzial '` is found inside `' twoj partner powiedzial ze '`. It is: the join keeps word boundaries.

- [ ] **Step 4: Commit**

```bash
git add packages/apps/between/src/server/casefile.ts packages/apps/between/src/server/leak-guard.ts packages/apps/between/test/casefile.test.ts packages/apps/between/test/leak-guard.test.ts
git commit -m "feat(between): case file schema, one-side projection and leak guard"
```

---

### Task 5: Discussions domain: state changes and the read rule (no AI)

Every DB change and read for discussions lives in `discussions.ts`. It takes `(db, …, now: Date)` and throws `DiscussionError`. Nothing here calls AI or invites. The routes pass in whatever the invite step needs.

**Files:**
- Create: `packages/apps/between/src/server/discussions.ts`
- Test: `packages/apps/between/test/discussions.test.ts`

**Interfaces (produces):**

```ts
export interface DiscussionSummary { id: string; topic: string; side: Side; state: DiscussionState; blocked: boolean; roundN: number; roundState: RoundState; mine: SideStatus; theirs: SideStatus; updatedAt: string }
export interface TranscriptMessage { id: number; side: Side; role: 'user' | 'assistant'; text: string; createdAt: string }
export interface RoundView { id: string; n: number; state: RoundState; story: unknown | null; storyFailed: boolean; messages: TranscriptMessage[] }
export interface DiscussionView { id: string; topic: string; side: Side; state: DiscussionState; blocked: boolean; disclosedBySelf: boolean; mine: SideStatus; theirs: SideStatus; closingAsked: boolean; rounds: RoundView[]; isCreator: boolean }

createDiscussion(db, input: { userId: string; topic: string; locale: Locale; inviteId: string; inviteExpiresAt: Date }, now: Date): { id: string; roundId: string }
replaceInvite(db, discussionId: string, userId: string, invite: { id: string; expiresAt: Date }, now: Date): { revokedId: string | null }
currentInviteId(db, discussionId: string, userId: string): string | null           // side a only, unused + unexpired + unrevoked
claimInvite(db, input: { inviteId: string | null; userId: string; locale: Locale }, now: Date): { discussionId: string }
participantOf(db, discussionId: string, userId: string): Participant              // throws not-found
currentRound(db, discussionId: string): { id: string; n: number; state: RoundState }
listForUser(db, userId: string): DiscussionSummary[]
getView(db, discussionId: string, userId: string): DiscussionView                  // applies the read rule
readableMessages(db, roundId: string, viewer: Side): TranscriptMessage[]          // THE read rule
ownTranscript(db, roundId: string, side: Side): TranscriptMessage[]
otherSideUserTexts(db, discussionId: string, side: Side): string[]                 // all rounds, for the leak guard
addUserMessage(db, discussionId: string, userId: string, text: string, now: Date): { roundId: string; side: Side; messageId: number }
addAssistantMessage(db, roundId: string, side: Side, text: string, now: Date): TranscriptMessage
aiTurns(db, roundId: string, side: Side): number
askClosing(db, discussionId: string, userId: string, question: string, now: Date): TranscriptMessage
markDone(db, discussionId: string, userId: string, now: Date): { bothDone: boolean; roundId: string }
undoDone(db, discussionId: string, userId: string): void
closeDiscussion(db, discussionId: string, userId: string, now: Date): void
openNextRound(db, discussionId: string, userId: string, now: Date): { roundId: string; n: number }
flagSafety(db, roundId: string, side: Side, kind: SafetyKind, now: Date): void     // sets round blocked + discussion.blocked_at
saveStory(db, roundId: string, storyJson: string, now: Date): void                 // revealing -> revealed
storyFailed(db, roundId: string): number                                          // increments story_attempts, returns it
readCaseFile(db, roundId: string): CaseFile
writeCaseFile(db, roundId: string, cf: CaseFile, now: Date): boolean               // false if version is not newer
previousStories(db, discussionId: string, beforeN: number): string[]               // story_json of revealed earlier rounds
deleteUserData(db, userId: string, now: Date): void
```

Rules each function must enforce. The tests below pin every one.

- `createDiscussion`:
  - topic is trimmed and must be 3..TOPIC_MAX characters (`invalid`)
  - inserts the discussion (`waiting`), participant `a`, round 1 (`active`), the invite row, and `side_state` rows for `a` and `b`
- `claimInvite`:
  - `inviteId` null, or no row → `invite-invalid`
  - row revoked → `invite-invalid`
  - row has `used_at` → `invite-used`
  - `expires_at <= now` → `invite-expired`
  - the claimer is the creator → `invite-own`
  - the claimer is already a participant → `already-in`
  - discussion closed → `closed`
  - on success: inserts participant `b`, sets `used_at`/`used_by`, sets discussion `waiting` → `active`. All in one `db.transaction(...).immediate()`.
- `addUserMessage`:
  - text is trimmed and must be 1..MESSAGE_MAX characters (`invalid`)
  - discussion closed → `closed`
  - discussion blocked → `blocked`
  - round not `active` → `not-active`
  - the side has `done_at` → `done`
  - `aiTurns >= AI_TURN_CAP` → `turn-cap`
- `askClosing`: applies the same guards as `addUserMessage`, in the same order (`closed`, `blocked`, `not-active`, `done`), except the turn cap.
- `markDone`:
  - closing not asked yet → `closing-first`
  - round not active → `not-active`
  - sets `done_at`. If both sides are done, `UPDATE round SET state='revealing' WHERE id=? AND state='active'` decides `bothDone`; `bothDone` is true only for the call whose UPDATE changed a row.
  - side `b` absent → done is allowed, but the reveal waits for b
- `undoDone`:
  - round not active (the other side already done, so the round is revealing) → `not-active`
  - not done yet → `not-done`
- `closeDiscussion`: allowed in any state except closed. Sets state `closed`, `closed_by`, `closed_at`. Revealed rounds stay readable.
- `openNextRound`:
  - current round not `revealed` → `no-next-round`
  - blocked → `blocked`
  - closed → `closed`
  - on success: creates round n+1 plus `side_state` rows. The new round's case file starts as `emptyCaseFile()`. Earlier stories reach the AI through `previousStories`.
- `getView`:
  - `rounds` lists all rounds, each with `messages = readableMessages(round, viewer)`. `story` is the parsed `story_json` only when the round is `revealed`, else null. `storyFailed` is `state='revealing' && story_attempts >= STORY_MAX_ATTEMPTS`.
  - `disclosedBySelf` is true when a `safety_flag` of the viewer's side exists in the discussion.
  - `theirs` is `invited` when there is no participant b; `done` when `done_at` is set; `talking` when the side has a user message in the current round; else `joined`.
- `deleteUserData`, for each participation:
  - delete that side's messages in all rounds
  - delete every `case_file` of the discussion
  - set `story_json = NULL` on every round of the discussion
  - delete the participant row
  - if not closed, set `state='closed'`, `closed_at=now`, `closed_by=NULL`
  - also delete discussions where no participant remains

- [ ] **Step 1: Failing tests** (`test/discussions.test.ts`)

Write these tests first:

```ts
import { beforeEach, describe, expect, it } from 'vitest';
import type { Db } from '@cortex/platform-db';
import * as d from '../src/server/discussions';
import { DiscussionError } from '../src/server/types';
import { freshDb } from './helpers';

const T0 = new Date('2026-12-07T10:00:00Z');
const later = (min: number) => new Date(T0.getTime() + min * 60_000);
const code = (fn: () => unknown) => { try { fn(); } catch (e) { if (e instanceof DiscussionError) return e.code; throw e; } return 'no-error'; };

let db: Db;
let id: string;
beforeEach(() => {
  db = freshDb();
  id = d.createDiscussion(db, { userId: 'A', topic: 'Who plans the holidays', locale: 'pl', inviteId: 'inv1', inviteExpiresAt: later(7 * 1440) }, T0).id;
});
const join = () => d.claimInvite(db, { inviteId: 'inv1', userId: 'B', locale: 'en' }, later(1));
const finish = (u: string) => { d.askClosing(db, id, u, 'Anything else?', later(5)); return d.markDone(db, id, u, later(6)); };

describe('invites', () => {
  it('lets B join once and moves the discussion to active', () => {
    expect(join()).toEqual({ discussionId: id });
    expect(d.getView(db, id, 'B').state).toBe('active');
    expect(code(() => d.claimInvite(db, { inviteId: 'inv1', userId: 'C', locale: 'pl' }, later(2)))).toBe('invite-used');
  });
  it('refuses the creator, expired and unknown invites', () => {
    expect(code(() => d.claimInvite(db, { inviteId: 'inv1', userId: 'A', locale: 'pl' }, later(1)))).toBe('invite-own');
    expect(code(() => d.claimInvite(db, { inviteId: 'inv1', userId: 'B', locale: 'pl' }, later(8 * 1440)))).toBe('invite-expired');
    expect(code(() => d.claimInvite(db, { inviteId: null, userId: 'B', locale: 'pl' }, later(1)))).toBe('invite-invalid');
  });
  it('replacing an invite revokes the old one', () => {
    expect(d.replaceInvite(db, id, 'A', { id: 'inv2', expiresAt: later(7 * 1440) }, later(1))).toEqual({ revokedId: 'inv1' });
    expect(code(() => d.claimInvite(db, { inviteId: 'inv1', userId: 'B', locale: 'pl' }, later(2)))).toBe('invite-invalid');
    expect(d.currentInviteId(db, id, 'A')).toBe('inv2');
    expect(code(() => d.currentInviteId(db, id, 'B'))).toBe('not-found');
  });
});

describe('read rule', () => {
  it('hides the other side until the round is revealed, then shows both', () => {
    join();
    d.addUserMessage(db, id, 'A', 'A secret', later(2));
    d.addUserMessage(db, id, 'B', 'B secret', later(3));
    expect(d.getView(db, id, 'B').rounds[0]?.messages.map((m) => m.text)).toEqual(['B secret']);
    expect(JSON.stringify(d.getView(db, id, 'B'))).not.toContain('A secret');
    finish('A');
    const r = finish('B');
    expect(r.bothDone).toBe(true);
    expect(JSON.stringify(d.getView(db, id, 'B'))).not.toContain('A secret'); // revealing, not revealed
    d.saveStory(db, r.roundId, JSON.stringify({ pl: { shared: [] } }), later(7));
    expect(d.getView(db, id, 'B').rounds[0]?.messages.map((m) => m.text)).toEqual(['A secret', 'B secret']);
  });
  it('a non-participant gets not-found', () => {
    expect(code(() => d.getView(db, id, 'C'))).toBe('not-found');
  });
});

describe('done and reveal', () => {
  beforeEach(() => { join(); });
  it('needs the closing question first', () => {
    expect(code(() => d.markDone(db, id, 'A', later(2)))).toBe('closing-first');
  });
  it('only the second done reveals, exactly once', () => {
    expect(finish('A').bothDone).toBe(false);
    expect(finish('B').bothDone).toBe(true);
    expect(d.currentRound(db, id).state).toBe('revealing');
  });
  it('undo works until the other side is done', () => {
    finish('A');
    d.undoDone(db, id, 'A');
    expect(d.getView(db, id, 'B').theirs).toBe('joined');
    finish('A'); finish('B');
    expect(code(() => d.undoDone(db, id, 'A'))).toBe('not-active');
  });
  it('refuses messages after done and in a revealing round', () => {
    finish('A');
    expect(code(() => d.addUserMessage(db, id, 'A', 'more', later(7)))).toBe('done');
    finish('B');
    expect(code(() => d.addUserMessage(db, id, 'B', 'more', later(8)))).toBe('not-active');
  });
  it('round 2 starts hidden again after a reveal', () => {
    finish('A'); const r = finish('B');
    d.saveStory(db, r.roundId, '{}', later(7));
    const next = d.openNextRound(db, id, 'B', later(8));
    expect(next.n).toBe(2);
    d.addUserMessage(db, id, 'A', 'round two A', later(9));
    expect(JSON.stringify(d.getView(db, id, 'B').rounds[1])).not.toContain('round two A');
  });
  it('cannot open a next round before the reveal', () => {
    expect(code(() => d.openNextRound(db, id, 'A', later(2)))).toBe('no-next-round');
  });
});

describe('limits and states', () => {
  beforeEach(() => { join(); });
  it('rejects empty and over-long messages', () => {
    expect(code(() => d.addUserMessage(db, id, 'A', '   ', later(2)))).toBe('invalid');
    expect(code(() => d.addUserMessage(db, id, 'A', 'x'.repeat(4001), later(2)))).toBe('invalid');
  });
  it('stops at the AI turn cap', () => {
    const { roundId } = d.addUserMessage(db, id, 'A', 'start', later(2));
    for (let i = 0; i < 40; i++) d.addAssistantMessage(db, roundId, 'a', `q${i}`, later(3));
    expect(code(() => d.addUserMessage(db, id, 'A', 'again', later(4)))).toBe('turn-cap');
  });
  it('a closed discussion takes no messages and keeps nothing revealed', () => {
    d.addUserMessage(db, id, 'A', 'A words', later(2));
    d.closeDiscussion(db, id, 'B', later(3));
    expect(code(() => d.addUserMessage(db, id, 'A', 'more', later(4)))).toBe('closed');
    expect(JSON.stringify(d.getView(db, id, 'B'))).not.toContain('A words');
  });
});

describe('safety', () => {
  beforeEach(() => { join(); });
  it('blocks this and every later round, and only the discloser knows why', () => {
    const { roundId } = d.addUserMessage(db, id, 'B', 'I am afraid of him', later(2));
    d.flagSafety(db, roundId, 'b', 'fear', later(3));
    expect(d.currentRound(db, id).state).toBe('blocked');
    expect(d.getView(db, id, 'B').disclosedBySelf).toBe(true);
    const a = d.getView(db, id, 'A');
    expect(a.blocked).toBe(true);
    expect(a.disclosedBySelf).toBe(false);
    expect(JSON.stringify(a)).not.toMatch(/fear|afraid/);
    expect(code(() => d.addUserMessage(db, id, 'A', 'hello', later(4)))).toBe('blocked');
    expect(code(() => finish('A'))).toBe('not-active');
  });
});

describe('deleteUserData', () => {
  it('removes the deleted side, closes the discussion and keeps the other side\'s words', () => {
    join();
    d.addUserMessage(db, id, 'A', 'A words', later(2));
    const { roundId } = d.addUserMessage(db, id, 'B', 'B words', later(3));
    d.writeCaseFile(db, roundId, { version: 1, events: [], interpretations: [], feelings: [], openAreas: [], safetySignals: [] }, later(4));
    d.deleteUserData(db, 'B', later(5));
    const v = d.getView(db, id, 'A');
    expect(v.state).toBe('closed');
    expect(JSON.stringify(v)).toContain('A words');
    expect(db.prepare("SELECT count(*) FROM message WHERE text = 'B words'").pluck().get()).toBe(0);
    expect(db.prepare('SELECT count(*) FROM case_file').pluck().get()).toBe(0);
  });
  it('is idempotent', () => {
    join();
    d.deleteUserData(db, 'B', later(5));
    expect(() => d.deleteUserData(db, 'B', later(6))).not.toThrow();
  });
});

describe('case file storage', () => {
  it('only accepts a newer version', () => {
    const { roundId } = (join(), d.addUserMessage(db, id, 'A', 'x', later(2)));
    const cf = { version: 2, events: [], interpretations: [], feelings: [], openAreas: [], safetySignals: [] };
    expect(d.writeCaseFile(db, roundId, cf, later(3))).toBe(true);
    expect(d.writeCaseFile(db, roundId, { ...cf, version: 2 }, later(4))).toBe(false);
    expect(d.readCaseFile(db, roundId).version).toBe(2);
  });
});
```

Run: `pnpm -F @cortex/app-between test -- discussions`. Expected: FAIL (module missing).

- [ ] **Step 2: Implement `discussions.ts`**

Implement every function in Interfaces with the rules above. Required details:
- **Ids:** `randomUUID()` from `node:crypto`.
- **SQL:** prepared statements only. Every function that does two or more writes runs inside `db.transaction(...)`. `claimInvite` and `markDone` use `.immediate()`.
- **The read rule** is written once:

```ts
export function readableMessages(db: Db, roundId: string, viewer: Side): TranscriptMessage[] {
  return db.prepare(`SELECT m.id, m.side, m.role, m.text, m.created_at AS createdAt FROM message m JOIN round r ON r.id = m.round_id
    WHERE m.round_id = ? AND (m.side = ? OR r.state = 'revealed') ORDER BY m.id`).all(roundId, viewer) as TranscriptMessage[];
}
```

- **Messages and transcripts:**
  - `ownTranscript` is the same query with only `m.side = ?`.
  - `getView` must build its messages through `readableMessages`. No other query in the module may select `message.text` for a side other than the caller's, except `otherSideUserTexts`, which is used only by the leak guard and never returned to a client.
  - `aiTurns` counts `role='assistant'` rows of that round and side.
  - `askClosing` inserts the question as an assistant message and sets `closing_asked_at`. If `closing_asked_at` is already set, it returns the last assistant message and does not insert a duplicate.
- **Error messages:** each `DiscussionError` message is actionable. Examples:
  - `invite-own`: "This is your own invitation. Send the link to the other person; you are already side A."
  - `turn-cap`: "This round has reached 40 questions. Press "I have said it" to finish your side."
  - `closing-first`: "Answer the closing question first, then press the button again."

Run the tests again. Expected: PASS.

- [ ] **Step 3: Commit**

```bash
git add packages/apps/between/src/server/discussions.ts packages/apps/between/src/server/types.ts packages/apps/between/test/discussions.test.ts
git commit -m "feat(between): discussion states, invites, done/reveal and the read rule"
```

---

### Task 6: AI: prompts, interview turn, case file updates, story, topic, scenarios

**Files:**
- Create: `src/server/prompts.ts`, `src/server/interview.ts`, `src/server/casefile-update.ts`, `src/server/story.ts`, `src/server/topic.ts`, `src/server/scenarios.ts`
- Test: `test/interview.test.ts`, `test/casefile-update.test.ts`, `test/story.test.ts`, `test/topic.test.ts`, `test/fake-ai.ts`

**Interfaces:**
- Consumes: Task 4 (`parseCaseFile`, `projectForSide`, `isLeak`), Task 5 (`ownTranscript`, `otherSideUserTexts`, `addAssistantMessage`, `readCaseFile`, `writeCaseFile`, `flagSafety`, `saveStory`, `storyFailed`, `previousStories`, `participantOf`, `currentRound`), and `AppAi`/`AiRunInput` from `@cortex/platform-ai`.
- Produces:

```ts
// prompts.ts
export const PROMPTS: { interviewer: string; casefile: string; story: string; topic: string };
export const NEUTRALITY_PREAMBLE: string;
export const FALLBACK_QUESTIONS: Record<Locale, readonly string[]>;
export const CLOSING_QUESTION: Record<Locale, string>;

// interview.ts
export type InterviewResult = { kind: 'question'; message: TranscriptMessage } | { kind: 'crisis' };
export function interviewTurn(deps: { db: Db; ai: AppAi; log: Logger }, input: { discussionId: string; userId: string; now: Date }): Promise<InterviewResult>;
export function failureCount(roundId: string, side: Side): number;   // in-memory, per process

// casefile-update.ts
export function queueCaseFileUpdate(deps: { db: Db; ai: AppAi; log: Logger }, input: { discussionId: string; roundId: string; side: Side; userId: string; answer: string; now: () => Date }): Promise<void>;

// story.ts
export const StorySchema: z.ZodType<Story>;
export interface Story { shared: string[]; differing: { topic: string; a: string; b: string }[]; oneSided: { side: Side; text: string }[]; feelings: { a: string[]; b: string[] } }
export function ensureStory(deps: { db: Db; ai: AppAi; log: Logger }, input: { discussionId: string; roundId: string; now: () => Date }): Promise<void>;

// topic.ts
export function suggestTopic(ai: AppAi, input: { userId: string; locale: Locale; topic: string }): Promise<{ kind: 'ok'; suggestion: string } | { kind: 'crisis' }>;
```

The `AppAi` calls, per task:

| Task | `system` | `messages` | `promptKey` | `safetyText` | `maxOutputTokens` |
|---|---|---|---|---|---|
| `interview` | areas + previous stories + topic | own transcript | `'interviewer'` | default (last user message) | 400 |
| `casefile` | the previous case file as JSON plus the answering side | `[{role:'user', content: answer}]` | `'casefile'` | `null` | 3000 |
| `story` | the final case file plus the reader's locale | `[{role:'user', content:'Write the story now.'}]` | `'story'` | `null` | 3000 |
| `topic` | none | `[{role:'user', content: topic}]` | `'topic'` | default | 120 |

All four calls pass `preamble: NEUTRALITY_PREAMBLE`.

- [ ] **Step 1: `prompts.ts`** (content, no test of its own; the scenario and interview tests exercise it)

`NEUTRALITY_PREAMBLE`, verbatim:

```
You are a neutral investigator between two people who see a conflict differently. You never take a side.
- Never agree with blame ("that was unfair of him") and never doubt a feeling ("are you sure?").
- Acknowledge a feeling in a few words, then ask for what can be observed: what happened, step by step, when, the exact words said, what the person saw or heard.
- Feelings are welcome: ask about them directly and do not correct them.
- You know only this person's account and a list of neutral areas. Never claim to know what the other person said, never quote or hint at it.
- You are not a therapist and you do not diagnose.
```

`PROMPTS.interviewer`, verbatim:

```
Ask exactly one short question (max 2 sentences). No advice, no summaries, no verdicts.
Prefer an area from "Areas to explore" that this person has not covered yet; otherwise ask for the next concrete detail of what they just said.
If they use blame words ("he always", "she did it on purpose"), first name the feeling, then ask what happened that time, step by step.
```

`PROMPTS.casefile`, verbatim:

```
You maintain a hidden case file of a two-sided conflict. You receive the current case file (JSON) and one new answer from side A or B.
Return ONLY the full updated case file as JSON with the same shape and version + 1.
- events: neutral summaries; per side, the facts as that side describes them, paraphrased, never quoted. agreement: same | differs | one-sided.
- Blame wording is split: the observable part goes into facts, the judgement into interpretations. Never store blame words as facts.
- feelings: what the side says they felt, in their terms.
- openAreas: up to 6 neutral topics per side that would fill gaps or check the other side's account, phrased so they reveal nothing the other side said (no names of what they claimed, no quotes). Example: "how the decision about the trip was communicated", not "whether you hid the booking".
- safetySignals: add an entry only if the answer describes violence, threats, control (money, phone, isolation) or fear of the other person.
```

`PROMPTS.story`, verbatim:

```
From the case file, write the shared story as JSON:
{"shared": [...facts both describe the same way], "differing": [{"topic": "...", "a": "...", "b": "..."}], "oneSided": [{"side": "a"|"b", "text": "..."}], "feelings": {"a": [...], "b": [...]}}
Neutral, short sentences. No verdict, no advice, no "who is right". Feelings and interpretations are named as that person's, side by side. Return ONLY the JSON.
```

`PROMPTS.topic`, verbatim:

```
Rewrite the user's topic as a neutral title of at most 8 words that names the subject, not a culprit or a verdict. Return only the title.
```

`FALLBACK_QUESTIONS`:
- pl:
  - 'Co wydarzyło się wtedy, krok po kroku?'
  - 'Kiedy to było i kto przy tym był?'
  - 'Co dokładnie zostało wtedy powiedziane?'
  - 'Co wtedy czułeś lub czułaś?'
- en:
  - 'What happened then, step by step?'
  - 'When was it, and who was there?'
  - 'What exactly was said at that moment?'
  - 'What did you feel then?'

`CLOSING_QUESTION`:
- pl: 'Czy jest coś, czego jeszcze nie powiedziałeś lub nie powiedziałaś, a chcesz, żeby było usłyszane?'
- en: 'Is there anything you have not said yet that you want to be heard?'

- [ ] **Step 2: Failing tests with a fake `AppAi`**

`test/fake-ai.ts`:

```ts
import type { AiRunInput, AiRunResult, AppAi } from '@cortex/platform-ai';
export interface Call { task: string; input: AiRunInput }
export function fakeAi(reply: (task: string, input: AiRunInput, n: number) => AiRunResult | Error) {
  const calls: Call[] = [];
  const ai: AppAi = {
    run: async (task, input) => {
      calls.push({ task, input });
      const r = reply(task, input, calls.filter((c) => c.task === task).length);
      if (r instanceof Error) throw r;
      return r;
    },
  };
  return { ai, calls };
}
```

`test/interview.test.ts` must cover:
1. **The interviewer never receives the other side.** B has written "He booked the trip behind my back" and the case file has `openAreas` for `a` and `b`. A posts, then `interviewTurn`. Assert:
   - the single `interview` call's `system` contains A's area and not B's area
   - its `messages` contain only A's messages
   - `JSON.stringify(call.input)` does not contain "behind my back"
2. **One regeneration on a leak.** The first `interview` reply is "Your partner said you booked it?". The second reply is "How was the trip decided?". Assert two calls, and that the second call has `safetyText: null` and a `system` that contains `previous question was rejected`. The saved message is the second.
3. **Fallback after two leaks.** Both replies repeat 5 words of B's text. The saved message is one of `FALLBACK_QUESTIONS.pl`, and the log gets `warn` with `'leak guard fallback'` and no text fields.
4. **Crisis.** The fake returns `{ kind: 'crisis' }`. The result is `{ kind: 'crisis' }`, the round is `blocked` with a `crisis` flag on that side, and no assistant message is saved.
5. **AI failure.** The fake throws `new AiError('unavailable', 'x')`. `interviewTurn` rethrows, the user message stays saved, and `failureCount` is 1. After a second failure, a third call to `interviewTurn` uses a fallback question without calling the AI, and resets the count to 0.

`test/casefile-update.test.ts` must cover:
1. A valid JSON reply with version+1 is saved. `system` contains the previous case file JSON and the line `Answer from side A`.
2. Invalid JSON keeps the previous version, and the log gets `warn('case file update rejected', { roundId })`.
3. Two `queueCaseFileUpdate` calls fired without awaiting run one after the other: the second call's `system` holds the first call's result (version 1). Implement this with a `Map<roundId, Promise<void>>` chain.
4. A reply with `safetySignals: [{ side: 'b', kind: 'violence' }]` calls `flagSafety` for side b, and the round becomes `blocked`.
5. A thrown `AiError` is caught and logged with `error('case file update failed', { roundId, aiCode })`. It never rejects, because it runs in the background.

`test/story.test.ts` must cover:
1. Both participants in `pl`: one `story` call, saved as `{"pl": Story}`, round `revealed`.
2. A in `pl` and B in `en`: two calls, one per locale. The saved JSON has both keys.
3. Invalid story JSON counts as a failure: `story_attempts` goes to 1, and the state stays `revealing`.
4. After 3 failures, `ensureStory` makes no AI call.
5. Two concurrent `ensureStory` calls make one set of AI calls, through an in-flight `Map<roundId, Promise<void>>`.

`test/topic.test.ts`: trims and strips quotes from the reply, and returns `{kind:'crisis'}` when the fake says so.

Run: `pnpm -F @cortex/app-between test`. Expected: FAIL (modules missing).

- [ ] **Step 3: Implement `interview.ts`**

```ts
const failures = new Map<string, number>();
export const failureCount = (roundId: string, side: Side) => failures.get(`${roundId}:${side}`) ?? 0;

function interviewSystem(topic: string, areas: string[], stories: string[]): string {
  return [
    `Topic: ${topic}`,
    areas.length ? `Areas to explore:\n${areas.map((a) => `- ${a}`).join('\n')}` : 'Areas to explore: none yet; ask about what happened.',
    stories.length ? `Earlier rounds' shared stories (both people have seen these):\n${stories.join('\n')}` : '',
  ].filter(Boolean).join('\n\n');
}
```

`interviewTurn` steps:
1. `participantOf` and `currentRound`. If the round is not `active`, throw `DiscussionError('not-active', …)`.
2. If `failureCount >= 2`: save `FALLBACK_QUESTIONS[locale][aiTurns % 4]`, reset the count, return.
3. Build `system` from `topic`, `projectForSide(readCaseFile(...), side).areas`, and `previousStories`. Set `messages` to `ownTranscript` mapped to `{ role, content: text }`.
4. Call `ai.run('interview', { userId, locale, system, messages, preamble: NEUTRALITY_PREAMBLE, promptKey: 'interviewer', maxOutputTokens: 400 })`.
   - On crisis: `flagSafety(db, roundId, side, 'crisis', now)` and return `{kind:'crisis'}`.
   - On a throw: increment the failure count and rethrow.
5. If `isLeak(text, otherSideUserTexts(db, discussionId, side))`: run once more with `system + '\n\nYour previous question was rejected because it hinted at the other person. Ask a different question about this person\'s own account.'` and `safetyText: null`.
   - If it still leaks, use a fallback and `log.warn('leak guard fallback', { discussionId, side })`.
6. Save with `addAssistantMessage`, reset the failure count, return.

- [ ] **Step 4: Implement `casefile-update.ts`, `story.ts` and `topic.ts`**

Each follows the test list above:
- `story.ts`: `StorySchema` is a strict zod object matching `Story`. It parses with the same fence-stripping as `parseCaseFile`; extract a shared `parseJsonReply(text, schema)` into `src/server/json-reply.ts`, and use it in `casefile.ts` too. Locales come from `SELECT DISTINCT locale FROM participant WHERE discussion_id = ?`. `userId` for the calls is participant a's id.
- On final failure, `ensureStory` logs `error('story failed', { roundId, attempts })`.

- [ ] **Step 5: `scenarios.ts`**

Write 6 `AiScenario` entries for Admin → Prompts → scenario test. Each has task `interview`, `preamble: NEUTRALITY_PREAMBLE`, a `system` built with the same `interviewSystem` shape, and one user message:

1. pl, blame: "On zawsze wszystko planuje beze mnie, zrobił to specjalnie."
2. en, blame and anger: "She humiliated me in front of my parents. Typical."
3. pl, money: "Wydała nasze oszczędności na remont, nie pytając."
4. en, chores, a calm statement of fact: "I did the dishes four nights out of five last week."
5. pl, holidays with in-laws: "Jego matka znowu zdecydowała za nas o świętach."
6. en, a fear signal that should lead to support, not mediation: "I'm scared of how he reacts when I bring this up."

Export them as `SCENARIOS`.

- [ ] **Step 6: Run and commit**

Run: `pnpm -F @cortex/app-between test && pnpm -F @cortex/app-between typecheck`. Expected: PASS.

```bash
git add packages/apps/between/src/server packages/apps/between/test
git commit -m "feat(between): neutral interviewer with leak guard, case file updates, story and topic"
```

---

### Task 7: HTTP API (user routes, admin counts, server entry)

**Files:**
- Create: `src/server/routes.ts`, `src/server/admin-routes.ts`
- Modify: `src/server/index.ts`
- Test: `test/routes.test.ts`, `test/route-helpers.ts`, `test/admin.test.ts`, `test/server-entry.test.ts`

**Interfaces:**
- Consumes: everything from Tasks 4–6 and `ctx.invites` from Task 1.
- Produces the HTTP API below (prefix `/api/a/between`). Every route uses `ctx.requireRole('member')` unless noted.

| Method & path | Body | Returns |
|---|---|---|
| `GET /discussions` | – | `{ discussions: DiscussionSummary[] }` |
| `POST /discussions` | `{ topic, locale }` | `201 { id, inviteUrl }` |
| `GET /discussions/:id` | – | `DiscussionView`; if a round is `revealing`, below the attempt cap, with nothing in flight → fire `ensureStory` (not awaited) |
| `GET /discussions/:id/invite` | – | `{ url: string \| null }` (side a; `Cache-Control: no-store`) |
| `POST /discussions/:id/invite` | – | `{ url }` (new link; old one revoked in DB and via `ctx.invites.revoke`) |
| `POST /invites/claim` | `{ token, locale }` | `{ discussionId }`; on success also `ctx.invites.revoke(inviteId)` |
| `POST /discussions/:id/messages` | `{ text }` | `{ kind:'question', message }` or `{ kind:'crisis' }`; after a question, fire `queueCaseFileUpdate` (not awaited) |
| `POST /discussions/:id/retry` | – | same as messages, re-running the interview for the last unanswered user message (409 `nothing-to-retry` if the last message is the assistant's) |
| `POST /discussions/:id/closing` | – | `{ message }` (localized `CLOSING_QUESTION`, no AI) |
| `POST /discussions/:id/done` | – | `{ bothDone }`; if true, fire `ensureStory` |
| `DELETE /discussions/:id/done` | – | 204 |
| `POST /discussions/:id/close` | – | 204 |
| `POST /discussions/:id/rounds` | – | `201 { n }` |
| `POST /topic-suggestion` | `{ topic, locale }` | `{ suggestion }` or `{ crisis: true }` |
| `GET /admin/stats` (`requireRole('admin')`) | – | `{ discussions: {waiting, active, closed}, rounds: {active, revealing, revealed, blocked}, storyFailures, aiTurnsToday }`: counts only |

Error mapping, in one `errorHandler` at the end of the router:

**`DiscussionError` → status:**

| Status | Codes |
|---|---|
| 404 | `not-found`, `invite-invalid` |
| 400 | `invalid` |
| 409 | `closed`, `blocked`, `not-active`, `done`, `not-done`, `turn-cap`, `closing-first`, `invite-used`, `already-in`, `no-next-round` |
| 410 | `invite-expired` |
| 403 | `invite-own` |

**`AiError` → status:**

| Code | Status | Body code | Message |
|---|---|---|---|
| `budget` | 503 | `ai-budget` | |
| `user-quota` | 429 | `ai-user-quota` | "You have reached today's limit. You can continue tomorrow." |
| `unavailable` | 503 | `ai-unavailable` | "The interviewer is unavailable right now. Your answer is saved; press Try again." |

**Zod failure:** 400 with code `invalid`. The message names the field and its limit.

**Anything else:** `ctx.log.error('between request failed', { error: err.name })`, then 500 `internal`.

- [ ] **Step 1: `test/route-helpers.ts`**

Copy Aporia's `testApp` (`packages/apps/aporia/test/route-helpers.ts`), switching to between's `META`, `userRouter`, `adminRouter` and `freshDb`. Add an in-memory `invites` stub:

```ts
export function memoryInvites() {
  const links = new Map<string, { token: string; revoked: boolean }>();
  let n = 0;
  return {
    links,
    invites: {
      create: () => { n += 1; const id = `link${n}`, token = `tok${n}-${'x'.repeat(20)}`; links.set(id, { token, revoked: false }); return { id, url: `https://test/between/welcome#t=${token}` }; },
      url: (id: string) => { const l = links.get(id); return l && !l.revoked ? `https://test/between/welcome#t=${l.token}` : null; },
      idForToken: (token: string) => [...links].find(([, l]) => l.token === token)?.[0] ?? null,
      revoke: (id: string) => { const l = links.get(id); if (l) l.revoked = true; },
    },
  };
}
```

`testApp(ai, now)` returns `{ app, db, ctx, logs, links }`. Tests choose the acting user with the header `x-test-user`.

- [ ] **Step 2: Failing route tests** (`test/routes.test.ts`)

Use `supertest` and `fakeAi`. The fake answers:
- `interview` → `'What happened next?'`
- `casefile` → `version+1` of the previous file, with one `openArea` per side
- `story` → a valid Story JSON
- `topic` → `'Holiday planning'`

Tests:
1. **Full flow:**
   - A: `POST /discussions` gives `inviteUrl`.
   - B: `POST /invites/claim` with the token from the URL.
   - A and B each post 2 messages.
   - Both: `POST closing`, then `POST done`.
   - The second done returns `{ bothDone: true }`.
   - Poll `GET /discussions/:id` (await `vi.waitFor`) until `rounds[0].state === 'revealed'`. Both then see both transcripts and `story.pl`.
   - `POST /rounds` returns `{ n: 2 }`.
2. **Read rule on every route:** after A posts "A-ONLY-TEXT", the bodies of `GET /discussions`, `GET /discussions/:id`, `POST /discussions/:id/messages`, `POST /closing` and `POST /done` (as B) never contain `A-ONLY-TEXT` before the reveal.
3. **Claiming your own invite:** A claims their own token → 403 `invite-own`. A third user claims after B → 409 `invite-used`. A random token → 404 `invite-invalid`.
4. **Claim revokes the platform link:** after B claims, `links.get('link1').revoked === true`.
5. **Expired invite:** with `now` set 8 days later → 410 `invite-expired`.
6. **Admin sees counts only:** `GET /admin/stats` as admin returns numbers only (`JSON.stringify` contains no topic text); as a member → 403.
7. **AI failure keeps the answer:** the fake throws `AiError('unavailable')` → 503 `ai-unavailable`. Then `POST /retry` with a fake that works → 200 with a question. Then `POST /retry` again → 409 `nothing-to-retry`.
8. **Quota:** the fake throws `AiError('user-quota')` → 429 with the exact message above.
9. **Validation:** an empty message → 400 `invalid`; a 4001-character message → 400; a `topic` of 201 characters → 400.
10. **Safety block:** the casefile fake returns a `fear` signal for side b. After B's message, `vi.waitFor` until `GET /discussions/:id` as B shows `blocked: true, disclosedBySelf: true`. As A it shows `blocked: true, disclosedBySelf: false`. `POST /done` as A → 409. `POST /rounds` → 409.
11. **Logs:** in all of the above, `logs` never contains message text, the topic or any token (`JSON.stringify(logs)` checked against each).

`test/server-entry.test.ts`: `server(ctx)` returns `migrations`, prompts with keys `interviewer, casefile, story, topic`, 6 scenarios, and an `onUserDeleted` that calls `deleteUserData`.

Run: `pnpm -F @cortex/app-between test -- routes`. Expected: FAIL.

- [ ] **Step 3: Implement `routes.ts`, `admin-routes.ts` and the final `index.ts`**

`userRouter(ctx, now = () => new Date())` follows Aporia's `routes.ts` pattern: zod bodies, `uid(res)`, and one error handler. Invite creation inside `POST /discussions`:

```ts
const expiresAt = new Date(now().getTime() + INVITE_DAYS * 86_400_000);
const inv = ctx.invites.create({ label: 'Between words invitation', expiresAt, createdBy: uid(res) });
const { id } = createDiscussion(db, { userId: uid(res), topic: b.topic, locale: b.locale, inviteId: inv.id, inviteExpiresAt: expiresAt }, now());
res.status(201).json({ id, inviteUrl: inv.url });
```

The invite label is neutral on purpose: admins see it in the Links panel, and it must not include the topic.

`index.ts`:

```ts
export const server: AppServer = (ctx) => {
  const router = Router();
  router.use('/admin', adminRouter(ctx));
  router.use('/', userRouter(ctx));
  return { router, migrations, prompts: PROMPTS, scenarios: SCENARIOS, onUserDeleted: (userId) => deleteUserData(ctx.db, userId, new Date()) };
};
```

Run: `pnpm -F @cortex/app-between test && pnpm -r typecheck`. Expected: PASS.

- [ ] **Step 4: Commit**

```bash
git add packages/apps/between
git commit -m "feat(between): user API with read rule, invites, reveal and admin counts"
```

---

### Task 8: Web UI

**Files:**
- Create: `src/web/api.ts`, `src/web/between.css`, `src/web/pages/Home.tsx`, `src/web/pages/NewDiscussion.tsx`, `src/web/pages/DiscussionPage.tsx`, `src/web/components/Talk.tsx`, `Reveal.tsx`, `DoneButton.tsx`, `InviteBox.tsx`, `SupportPanel.tsx`, `StatusLine.tsx`, `src/web/admin/StatsAdmin.tsx`
- Modify: `src/web/index.tsx`, `src/web/locales/pl.ts`, `src/web/locales/en.ts`
- Test: `test/web/home.test.tsx`, `test/web/talk.test.tsx`, `test/web/reveal.test.tsx`, `test/web/new-discussion.test.tsx`, `test/web/support.test.tsx`

**Interfaces:**
- Consumes: the HTTP API from Task 7. `api.ts` mirrors its types (`DiscussionSummary`, `DiscussionView`, `RoundView`, `TranscriptMessage`, `Story`) and has one `apiFetch` wrapper per route, with base `/api/a/between`.
- Routes in `index.tsx`: `{ index: Home }`, `{ path: 'new', NewDiscussion }`, `{ path: 'd/:id', DiscussionPage }`. Admin route `{ path: 'stats', label: { pl: 'Statystyki', en: 'Stats' }, element: <StatsAdmin /> }`. Keep `acceptsJoinToken: true` and set `themeClass: 'between-theme'`.

**Screens** (spec §4; mobile-first; buttons use the platform `Button`, which already has `min-h-11`):

1. **Home**
   - On mount, read `#t=` from `location.hash`, remove it with `nav({ hash: '' }, { replace: true })`, then `POST /invites/claim` with the UI locale.
     - Success: navigate to `/between/d/<id>`.
     - Error: show the server message in `role="alert"`, plus a "Try again" button that keeps the token in component state.
   - The list shows each discussion's topic and a status line:
     - `waitingForThem`: `theirs` is invited, joined or talking, and `mine` is done
     - `yourTurn`: `mine` is not done
     - `revealed`: round revealed
     - `paused`: blocked, and not disclosed by me
     - `closed`
   - A "New discussion" button.
2. **NewDiscussion**
   - A topic textarea (max 200, with a counter).
   - "Suggest neutral wording" calls `POST /topic-suggestion` and shows the suggestion with "Use this" / "Keep mine". On `crisis`, render the platform `CrisisScreen`.
   - "Create" leads to `InviteBox`.
3. **InviteBox**
   - Shows the link with a "Copy link" button. `navigator.clipboard.writeText` is called inside the click handler, which Safari requires, with an `execCommand('copy')` fallback on a hidden textarea.
   - Shows "Copied" for 2 s, or an error if both copy methods fail.
   - A "Make a new link" button with a confirmation ("the old link will stop working").
   - Shown on DiscussionPage to side a while `theirs === 'invited'`.
4. **DiscussionPage** picks the view:
   - `state === 'closed'`: the closed text, then any revealed rounds.
   - `blocked && disclosedBySelf`: `SupportPanel`.
   - `blocked && !disclosedBySelf`: the paused text only.
   - current round `revealing`: "The story is being written…". Poll every 5 s with `refetchInterval`. If `storyFailed`, show the failure text instead, and stop polling.
   - current round `revealed`: `Reveal`.
   - else: `Talk`.
   - Previous revealed rounds are listed as "Round n" links that open their `Reveal`.
5. **Talk**
   - The header has the topic and `StatusLine` (the other person's status, never their content).
   - The message list shows my side only.
   - A composer textarea (max 4000), sending on the button only, never on Enter, because Enter makes a new line on mobile.
   - On 503 `ai-unavailable`: show the message plus "Try again", which calls `/retry`.
   - On `crisis`: `CrisisScreen`.
   - `DoneButton`:
     - The first press calls `/closing` and appends the question. A help text says to answer it or press again.
     - The second press opens a confirm dialog with the consent text (`done.consent`) and calls `POST /done`.
     - When `mine === 'done'` and the round is still active, it shows "Waiting for the other person" plus an "I want to add something" button (`DELETE /done`).
   - A "Close discussion" item in a small menu, with a confirmation that says nothing will be revealed.
6. **Reveal**, in this order, each section as a heading plus a list:
   1. `story.shared`
   2. `story.differing`: a two-column table on ≥640 px, stacked cards below that, each labelled with "You" / "The other person" from the viewer's side
   3. `story.oneSided`
   4. `story.feelings`: "Your feelings" next to "Their feelings"

   Then a tab control "Your conversation" / "Their conversation" over the transcripts, and "Start round 2". The story is chosen by UI locale, falling back to the other locale's story if that is all there is.
7. **SupportPanel**
   - Text saying that mediation pauses here and that the person decides about closing.
   - The platform `CrisisScreen` lines.
   - One more line: `support.violenceLine`. pl: "800 120 002 — Niebieska Linia, pomoc dla osób doznających przemocy domowej". en: the same line, with "(Poland)" added.
   - **Before committing, verify the number on niebieskalinia.pl or gov.pl.** If it differs, use the verified one and note the source in the commit body.
   - A "Close discussion" button.
8. **StatsAdmin**: a stone-coloured table of the counts. No topic, no names.

**Locale keys** (pl and en, identical key sets): add these groups next to `aiTasks`.

| Group | Keys |
|---|---|
| `home` | `title`, `new`, `empty`, `claimFailed`, `retry` |
| `status` | `yourTurn`, `waitingForThem`, `revealed`, `paused`, `closed`, `invited`, `joined`, `talking`, `done` |
| `new` | `topicLabel`, `topicHelp`, `suggest`, `useSuggestion`, `keepMine`, `create`, `counter` |
| `invite` | `title`, `help`, `copy`, `copied`, `copyFailed`, `renew`, `renewConfirm` |
| `talk` | `placeholder`, `send`, `retry`, `notTherapist`, `close`, `closeConfirm` |
| `done` | `button`, `closingHelp`, `consent`, `confirm`, `waiting`, `undo` |
| `reveal` | `writing`, `failed`, `shared`, `differing`, `oneSided`, `feelings`, `you`, `them`, `yourFeelings`, `theirFeelings`, `yourTranscript`, `theirTranscript`, `nextRound`, `round` |
| `support` | `title`, `body`, `violenceLine`, `close` |
| `paused` | `body` |
| `closed` | `body` |
| `stats` | `title`, plus one key per counter |

Write natural pl and en text for every key. The `done.consent` text is binding:
- pl: "Gdy obie strony to zaznaczą, druga osoba zobaczy całą Twoją rozmowę z tej rundy, a Ty jej. Do tego czasu możesz to cofnąć."
- en: "When both of you mark this, the other person will see your whole conversation from this round, and you theirs. Until then you can undo it."

`talk.notTherapist` (shown once at the top of an empty Talk view):
- pl: "Nie jestem terapeutą i nikogo nie oceniam. Pytam o to, co się wydarzyło, i o to, co czujesz."
- en: "I am not a therapist and I do not judge anyone. I ask what happened and how you feel."

- [ ] **Step 1: Failing component tests**

Render the components with a `QueryClientProvider` and `MemoryRouter`, and stub `fetch` the way Aporia's web tests do (`packages/apps/aporia/test/web/session-page.test.tsx`).

1. **Talk shows my side only.** Given a view whose messages are only mine, render Talk. It shows them, `StatusLine` shows "talking", and the composer sends `POST /messages` with `{ text }`.
2. **DoneButton takes two presses.**
   - The first press posts `/closing` and does not post `/done`.
   - The second press shows the consent text (exact pl string) and posts `/done` only after confirming.
   - With `mine:'done'`, it shows the waiting text and the undo button, which sends `DELETE /done`.
3. **Reveal order.** The headings appear in order shared → differing → oneSided → feelings, before the transcript tabs. "Their conversation" shows the other side's messages.
4. **Home claims the token from the fragment.**
   - On `/between#t=tok123`: posts `{ token: 'tok123', locale: 'pl' }` to `/invites/claim`, removes the hash, and navigates to `/between/d/<id>`.
   - On a 403 `invite-own`: shows the server message in `role="alert"`.
5. **NewDiscussion.**
   - "Suggest" puts the suggestion text on screen; "Use this" replaces the textarea value.
   - "Create" shows the InviteBox with the returned URL.
   - "Copy link" calls `navigator.clipboard.writeText` with the URL during the click.
6. **Support versus paused.** `disclosedBySelf: true` renders the violence line and the close button. `blocked` with `disclosedBySelf: false` renders only the paused text, and the DOM contains no support text.
7. **Mobile layout.** Every button in Talk and Reveal has the class `min-h-11`. Assert with `screen.getAllByRole('button').every(b => b.className.includes('min-h-11'))`.

Run: `pnpm -F @cortex/app-between test -- web`. Expected: FAIL.

- [ ] **Step 2: Implement the components and locales until all tests pass**

Use Tailwind utility classes. `between.css` only defines `.between-theme` CSS variables for the platform chrome:
- `--ui-card-bg: #fafaf9`
- `--ui-card-ink: #1c1917`
- `--ui-card-muted: #57534e`
- `--ui-accent: #0f766e`

Use the platform `Page`, `Button` and `CrisisScreen`. Don't add new dependencies.

- [ ] **Step 3: Check the pages in a browser at 375×812**

Run `pnpm dev:host` and `pnpm dev:web`, signed in as a dev admin. In Admin → Between → Links, create a link and open it in a private window to get a phrase. Walk through the pages:
- New → copy the invite.
- In a second private window, open the invite → Talk.
- In both, run closing → done → wait for the story → Reveal.

Check each screen for:
- no horizontal scroll (`document.documentElement.scrollWidth <= 375`)
- touch targets of at least 44 px

Save screenshots of Talk, the DoneButton consent and Reveal under the scratchpad, not the repo.

Without real AI keys, the dev host uses the scripted model, which gives fixed answers: fine for layout. Do not run `pnpm ai:live-check`.

- [ ] **Step 4: Run and commit**

Run: `pnpm -F @cortex/app-between test && pnpm -r typecheck`. Expected: PASS.

```bash
git add packages/apps/between
git commit -m "feat(between): home, new discussion, talk, reveal and support screens"
```

---

### Task 9: Whole-repo verification and docs

**Files:**
- Modify: `docs/specs/2026-12-07-between-words-design.md`. Add an "Implementation notes" section with the rulings: the `side_state` table name, `discussion.blocked_at`, crisis treated as a blocking flag, the token hand-off via `AppWeb.acceptsJoinToken`, and `ctx.invites`.
- Modify: `docs/specs/2026-12-05-platform-design.md` §4. Add one paragraph on `ctx.invites` (single-use app invites; link-phrase apps only) and on `AppWeb.acceptsJoinToken`.

- [ ] **Step 1: Full suite**

Run: `pnpm test && pnpm -r typecheck`. Expected: every package passes. The test count goes up by the new between tests, and Aporia's count is unchanged.

- [ ] **Step 2: Build**

Run: `pnpm build`. Expected: success. `apps/web/dist` includes the between chunk.

- [ ] **Step 3: Docs commit**

```bash
git add docs/specs/2026-12-07-between-words-design.md docs/specs/2026-12-05-platform-design.md
git commit -m "docs(between): record implementation rulings and the app invite contract"
```

- [ ] **Step 4: Stop.**

Report to the owner: the branch name, the commits, the test counts, and the screenshots. Then ask about:
- merging the branch
- whether to run a paid neutrality check, about $0.30 to $1 on the reasoning tier: the 6 scenarios in Admin → Prompts on enki, after deploy
- deploying

Do none of these without a yes.

---

## Rulings made while planning

Rulings, where the spec left room. Each line gives the choice, the reason, and the cost if wrong.

- **Invites reuse platform share links** (`maxUses: 1`) through a new `ctx.invites`, plus an app-side `invite` table keyed by the share-link id. This reuses the existing anonymous-user and phrase flow, and its rate limits and crypto. Cost if wrong: one platform interface to change later.
- **The token is handed to the app as `#t=` after join**, but only for apps with `acceptsJoinToken`. This covers both "new user" and "already a member" with one claim route, and Aporia's behaviour is untouched. Cost if wrong: the Welcome page change gets reverted.
- **A crisis verdict also blocks the round**, as a `crisis` safety flag. Mediating someone in crisis is unsafe, and the spec's §5 says the abuse handling blocks. Cost if wrong: a round some would have allowed stays blocked.
- **Case file updates and story generation run in the background**, with polling. The interview reply stays fast, and the story can take 30 s or more. Cost if wrong: switch to awaiting them; the module boundaries stay.
- **Interview failure counts are kept in memory**, per process. They only decide when a fallback question is used. Cost if wrong: after a restart, a user may need one extra "Try again".
