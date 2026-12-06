import { Router, json, type Request, type RequestHandler, type Response } from 'express';
import { z } from 'zod';
import { createLogger, type AppMeta } from '@cortex/platform-core';
import {
  AiError, LLM_PROVIDERS, activatePromptVersion, clearModelOverride, createAppAi, createPromptVersion, getMonthlyBudgetUsd,
  listPromptVersions, monthSpendUsd, resolveModel, setModelOverride, setMonthlyBudgetUsd, usageSummary, type AiErrorCode,
} from '@cortex/platform-ai';
import {
  AlreadyMemberError, NoCredentialAccountError, addExistingUserToApp, createMemberAccount, createShareLink, getAppRole, getOrganizationId, listShareLinks, revealShareLinkToken, revokeShareLink, roleSatisfies, setUserPassword,
} from '@cortex/platform-auth';
import type { AppServerResult } from '@cortex/platform-server';
import type { HostDeps } from '../create-host';
import type { LoadedApp } from '../loader';
import { sessionUser, type SessionUser } from '../session';
import { lookupUsers } from '../users';
import { deleteEverywhere, sendUserDeletionError } from './me';

interface OkApp { meta: AppMeta; result: AppServerResult }
type ScenarioKind = 'ok' | 'crisis' | 'error';

const log = createLogger('host:admin');
const SAFETY_TASK = '_safety';
const MAX_PROMPT_CHARS = 20000;

const PathParam = z.string().min(1).max(200);
const UserIdParam = z.object({ userId: z.string().min(1).max(200) });
const ShareLinkIdParam = z.object({ id: z.string().uuid() });
const RoleBody = z.object({ role: z.string() });
const AccountBody = z.object({ email: z.string().email(), role: z.string(), name: z.string().optional(), password: z.string().optional() });
const NewAccountBody = z.object({
  email: z.string().email(), name: z.string().trim().min(1).max(100), password: z.string().min(12).max(200), role: z.string(),
});
const PasswordBody = z.object({ password: z.string().min(12).max(200) });
const ShareLinkBody = z.object({
  label: z.string().trim().min(1).max(80), maxUses: z.number().int().min(1).nullable(), expiresAt: z.string().datetime().nullable(),
});
const PAST_EXPIRY_MESSAGE = 'The expiry date is in the past. Pick a future date or leave it empty.';
const OverrideBody = z.object({ task: z.string(), provider: z.enum(LLM_PROVIDERS), modelId: z.string().trim().min(1).max(200) });
const BudgetBody = z.object({ monthlyUsd: z.number().finite().min(0) });
const PromptBody = z.object({ body: z.string().min(1).max(MAX_PROMPT_CHARS) });
const VersionBody = z.object({ version: z.number().int().min(1) });

// Shown to the admin instead of AiError.message or provider text, which may echo the draft or scenario messages.
const SCENARIO_ERROR_TEXT: Record<AiErrorCode | 'internal', string> = {
  'unknown-task': 'This scenario uses a task the app does not declare in meta.aiTasks. Fix the scenario in the app code.',
  budget: 'The AI budget for this app is used up. Raise it in Admin → AI, then run the test again.',
  'user-quota': 'You reached today\'s AI call cap for this app. Try again after 00:00 UTC, or raise AI_USER_DAILY_CALLS in .env.',
  unavailable: 'The AI call failed. Try again; if it repeats, switch the model in Admin → AI.',
  internal: 'The scenario failed on the server. Try again; if it repeats, check the server logs.',
};

function fail(res: Response, status: number, code: string, message: string): void {
  res.status(status).json({ code, message });
}
const bad = (res: Response, message: string) => fail(res, 400, 'bad-request', message);
const isSuperadmin = (u: SessionUser) => u.role === 'admin';

// Express 5 types params as string | string[]; an invalid value becomes '', which matches no app, task or prompt key.
function param(req: Request, name: string): string {
  const parsed = PathParam.safeParse(req.params[name]);
  return parsed.success ? parsed.data : '';
}

function actor(res: Response): SessionUser {
  const u = sessionUser(res.locals);
  if (!u) throw new Error('Admin route reached without a session user; mount it behind the appAdmin guard.');
  return u;
}

interface Refusal { code: 'owner' | 'admin-only' | 'other-apps'; message: string }
const OWNER_PASSWORD_REFUSAL: Refusal = { code: 'owner', message: 'The superadmin password cannot be reset here. Use pnpm reset:password on the server.' };
const ADMIN_ONLY_REFUSAL: Refusal = { code: 'admin-only', message: 'Only the superadmin can change or remove an app admin. Ask the superadmin.' };
const OTHER_APPS_REFUSAL: Refusal = { code: 'other-apps', message: 'This person also has access to other apps; ask the superadmin to reset the password.' };
const refuse = (res: Response, r: Refusal) => fail(res, 403, r.code, r.message);

export function adminRoutes(loaded: readonly LoadedApp[], deps: HostDeps): Router {
  const db = deps.platformDb;
  const apps = new Map<string, OkApp>(loaded.flatMap((a) => (a.status === 'ok' ? [[a.slug, { meta: a.meta, result: a.result }] as const] : [])));
  const r = Router();
  r.use(json({ limit: '200kb' }));

  const shareLinkUrl = (slug: string, token: string) => `${deps.baseURL.replace(/\/$/, '')}/${slug}/welcome#t=${token}`;

  const appOf = (req: Request): OkApp => {
    const slug = param(req, 'slug');
    const a = apps.get(slug);
    if (!a) throw new Error(`Admin route reached for unknown app "${slug}"; mount it behind the appAdmin guard.`);
    return a;
  };
  const organizationOf = (slug: string): string => {
    const id = getOrganizationId(db, slug);
    if (!id) throw new Error(`App "${slug}" has no organization. Restart the host so it creates one.`);
    return id;
  };
  const taskNames = (meta: AppMeta) => [...Object.keys(meta.aiTasks), SAFETY_TASK];
  const isTask = (meta: AppMeta, task: string) => task === SAFETY_TASK || Object.hasOwn(meta.aiTasks, task);
  const isPromptKey = (result: AppServerResult, key: string) => Object.hasOwn(result.prompts ?? {}, key);

  const isOnlyMemberOf = (slug: string, userId: string): boolean => {
    const rows = db.prepare('SELECT organizationId, role FROM member WHERE userId = ?').all(userId) as { organizationId: string; role: string }[];
    return rows.length === 1 && rows[0]?.organizationId === organizationOf(slug) && rows[0].role === 'member';
  };

  const hasPasswordSignIn = (userId: string): boolean =>
    db.prepare(`SELECT 1 FROM account WHERE userId = ? AND providerId = 'credential'`).pluck().get(userId) !== undefined;
  const isSuperadminUser = (userId: string): boolean => db.prepare('SELECT role FROM user WHERE id = ?').pluck().get(userId) === 'admin';

  /** Why the actor may not reset this member's password, or null when the reset is allowed (anonymous users aside). */
  const resetRefusal = (actorUser: SessionUser, slug: string, userId: string, targetRole: string): Refusal | null => {
    if (targetRole === 'owner' || isSuperadminUser(userId)) return OWNER_PASSWORD_REFUSAL;
    if (isSuperadmin(actorUser)) return null;
    if (targetRole !== 'member') return ADMIN_ONLY_REFUSAL;
    if (!isOnlyMemberOf(slug, userId)) return OTHER_APPS_REFUSAL;
    return null;
  };

  const appAdmin: RequestHandler = (req, res, next) => {
    const u = sessionUser(res.locals);
    const slug = param(req, 'slug');
    if (!u) {
      fail(res, 401, 'signed-out', 'Sign in first.');
      return;
    }
    if (!isSuperadmin(u) && !roleSatisfies(getAppRole(db, slug, u.id), 'admin')) {
      fail(res, 403, 'forbidden', `You need the admin role in ${slug}. Ask the superadmin for access.`);
      return;
    }
    if (!apps.has(slug)) {
      fail(res, 404, 'unknown-app', `No running app "${slug}". Check the slug; if the app failed to load, see the server log.`);
      return;
    }
    next();
  };

  r.get('/apps/:slug/members', appAdmin, (req, res) => {
    const { meta } = appOf(req);
    const rows = db.prepare('SELECT userId, role FROM member WHERE organizationId = ?').all(organizationOf(meta.slug)) as { userId: string; role: string }[];
    const users = new Map(lookupUsers(db, rows.map((m) => m.userId)).map((u) => [u.id, u]));
    const me = actor(res);
    const members = rows.map((m) => ({
      userId: m.userId, name: users.get(m.userId)?.name ?? '?', isAnonymous: users.get(m.userId)?.isAnonymous ?? false, role: m.role,
      canReset: resetRefusal(me, meta.slug, m.userId, m.role) === null && hasPasswordSignIn(m.userId),
    }));
    const plainAnonymous = (m: (typeof members)[number]) => m.isAnonymous && m.role === 'member';
    res.json({ members: members.filter((m) => !plainAnonymous(m)), anonymousCount: members.filter(plainAnonymous).length });
  });

  r.patch('/apps/:slug/members/:userId', appAdmin, (req, res) => {
    const { meta } = appOf(req);
    const assignable = meta.roles.filter((role) => role !== 'owner');
    const params = UserIdParam.safeParse(req.params);
    const body = RoleBody.safeParse(req.body);
    if (!params.success) return bad(res, 'Put a user id in the path.');
    if (!body.success || !assignable.includes(body.data.role)) return bad(res, `Role must be one of: ${assignable.join(', ')}.`);
    const current = getAppRole(db, meta.slug, params.data.userId);
    if (current === null) return fail(res, 404, 'not-member', 'That user is not a member of this app. Reload the member list.');
    if (current === 'owner') return fail(res, 403, 'owner', 'The owner membership belongs to the superadmin and cannot be changed. Pick another member.');
    if (!isSuperadmin(actor(res)) && (body.data.role !== 'member' || current !== 'member')) return refuse(res, ADMIN_ONLY_REFUSAL);
    db.prepare('UPDATE member SET role = ? WHERE organizationId = ? AND userId = ?').run(body.data.role, organizationOf(meta.slug), params.data.userId);
    res.status(204).end();
  });

  r.delete('/apps/:slug/members/:userId', appAdmin, (req, res) => {
    const { meta } = appOf(req);
    const params = UserIdParam.safeParse(req.params);
    if (!params.success) return bad(res, 'Put a user id in the path.');
    const current = getAppRole(db, meta.slug, params.data.userId);
    if (current === null) return fail(res, 404, 'not-member', 'That user is not a member of this app. Reload the member list.');
    // Actor before owner: an app admin facing the owner row is told to ask the superadmin; only the superadmin,
    // who could otherwise remove it, needs to learn that the owner membership itself is fixed.
    if (!isSuperadmin(actor(res)) && (current !== 'member' || isSuperadminUser(params.data.userId))) return refuse(res, ADMIN_ONLY_REFUSAL);
    if (current === 'owner') return fail(res, 403, 'owner', 'The owner membership belongs to the superadmin and cannot be removed. Pick another member.');
    db.prepare('DELETE FROM member WHERE organizationId = ? AND userId = ?').run(organizationOf(meta.slug), params.data.userId);
    res.status(204).end();
  });

  r.put('/apps/:slug/members/:userId/password', appAdmin, async (req, res) => {
    const { meta } = appOf(req);
    const params = UserIdParam.safeParse(req.params);
    const body = PasswordBody.safeParse(req.body);
    if (!params.success) return bad(res, 'Put a user id in the path.');
    if (!body.success) return bad(res, 'Send { password } with at least 12 characters.');
    const targetRole = getAppRole(db, meta.slug, params.data.userId);
    if (targetRole === null) return fail(res, 404, 'not-member', 'That user is not a member of this app. Reload the member list.');
    const refusal = resetRefusal(actor(res), meta.slug, params.data.userId, targetRole);
    if (refusal) return refuse(res, refusal);
    try {
      await setUserPassword(deps.auth, params.data.userId, body.data.password);
    } catch (err) {
      if (err instanceof NoCredentialAccountError) return bad(res, err.message);
      throw err;
    }
    res.status(204).end();
  });

  r.post('/apps/:slug/accounts', appAdmin, async (req, res) => {
    const { meta } = appOf(req);
    const assignable = meta.roles.filter((role) => role !== 'owner');
    const body = AccountBody.safeParse(req.body);
    if (!body.success || !assignable.includes(body.data.role)) {
      return bad(res, `Send email, a role from: ${assignable.join(', ')}, and for a new person a name and a password of 12+ characters.`);
    }
    if (!isSuperadmin(actor(res)) && body.data.role !== 'member') {
      return fail(res, 403, 'forbidden', 'Only the superadmin grants the admin role. Create the account as member, or ask the superadmin.');
    }
    if (db.prepare('SELECT 1 FROM user WHERE lower(email) = lower(?)').pluck().get(body.data.email) !== undefined) {
      try {
        const { userId } = await addExistingUserToApp(db, { email: body.data.email, appSlug: meta.slug, role: body.data.role });
        return void res.json({ userId, attached: true });
      } catch (err) {
        if (err instanceof AlreadyMemberError) return fail(res, 409, 'already-member', err.message);
        throw err;
      }
    }
    const created = NewAccountBody.safeParse(body.data);
    if (!created.success) return bad(res, 'Send a name and a password of 12+ characters for a new account.');
    const { userId } = await createMemberAccount(deps.auth, db, { ...created.data, appSlug: meta.slug });
    res.status(201).json({ userId });
  });

  r.get('/apps/:slug/share-links', appAdmin, (req, res) => {
    res.json({ links: listShareLinks(db, appOf(req).meta.slug, new Date(), deps.shareLinkKey) });
  });

  r.post('/apps/:slug/share-links', appAdmin, (req, res) => {
    const { meta } = appOf(req);
    if (meta.access !== 'link-phrase') return bad(res, `${meta.slug} uses "${meta.access}" access; share links apply to link-phrase apps only.`);
    const body = ShareLinkBody.safeParse(req.body);
    if (!body.success) return bad(res, 'Send { label, maxUses: whole number ≥ 1 or null, expiresAt: ISO date-time or null }.');
    if (body.data.expiresAt && new Date(body.data.expiresAt) <= new Date()) return bad(res, PAST_EXPIRY_MESSAGE);
    const { id, token } = createShareLink(db, {
      app: meta.slug, label: body.data.label, maxUses: body.data.maxUses,
      expiresAt: body.data.expiresAt ? new Date(body.data.expiresAt) : null, createdBy: actor(res).id,
    }, deps.shareLinkKey);
    res.status(201).json({ id, url: shareLinkUrl(meta.slug, token) });
  });

  r.get('/apps/:slug/share-links/:id/url', appAdmin, (req, res) => {
    const { meta } = appOf(req);
    const params = ShareLinkIdParam.safeParse(req.params);
    const token = params.success ? revealShareLinkToken(db, deps.shareLinkKey, meta.slug, params.data.id) : null;
    res.set('Cache-Control', 'no-store');
    if (token === null) {
      return fail(res, 404, 'not-copyable', 'This link cannot be copied: it was created before copying existed, is no longer active, or the server secret changed. Create a new link.');
    }
    log.info('share link revealed', { app: meta.slug, linkId: params.success ? params.data.id : null, actorId: actor(res).id });
    res.json({ url: shareLinkUrl(meta.slug, token) });
  });

  r.delete('/apps/:slug/share-links/:id', appAdmin, (req, res) => {
    const { meta } = appOf(req);
    const params = ShareLinkIdParam.safeParse(req.params);
    const active = params.success && listShareLinks(db, meta.slug, new Date(), deps.shareLinkKey).some((l) => l.id === params.data.id && l.revokedAt === null);
    if (!params.success || !active) return fail(res, 404, 'not-found', 'Share link not found or already revoked. Reload the list.');
    revokeShareLink(db, meta.slug, params.data.id);
    res.status(204).end();
  });

  r.get('/apps/:slug/ai', appAdmin, (req, res) => {
    const { meta } = appOf(req);
    const now = new Date();
    const tasks = [
      ...Object.entries(meta.aiTasks).map(([task, spec]) => ({ task, tier: spec.tier, description: spec.description })),
      { task: SAFETY_TASK, tier: 'trivial' as const, description: 'Platform safety check on every user message' },
    ].map((t) => {
      const { provider, modelId, source } = resolveModel(db, meta.slug, t.task, t.tier);
      return { ...t, provider, modelId, source };
    });
    res.json({ tasks, budgetUsd: getMonthlyBudgetUsd(db, meta.slug), spentUsd: monthSpendUsd(db, meta.slug, now), usage: usageSummary(db, meta.slug, now) });
  });

  r.put('/apps/:slug/ai/override', appAdmin, (req, res) => {
    const { meta } = appOf(req);
    const body = OverrideBody.safeParse(req.body);
    if (!body.success || !isTask(meta, body.data.task)) {
      return bad(res, `Send { task, provider, modelId } with task one of: ${taskNames(meta).join(', ')}; provider one of: ${LLM_PROVIDERS.join(', ')}.`);
    }
    setModelOverride(db, meta.slug, body.data.task, body.data.provider, body.data.modelId);
    res.status(204).end();
  });

  r.delete('/apps/:slug/ai/override/:task', appAdmin, (req, res) => {
    const { meta } = appOf(req);
    const task = param(req, 'task');
    if (!isTask(meta, task)) return bad(res, `Task must be one of: ${taskNames(meta).join(', ')}.`);
    clearModelOverride(db, meta.slug, task);
    res.status(204).end();
  });

  r.put('/apps/:slug/ai/budget', appAdmin, (req, res) => {
    const body = BudgetBody.safeParse(req.body);
    if (!body.success) return bad(res, 'Send { monthlyUsd } as a number ≥ 0.');
    setMonthlyBudgetUsd(db, appOf(req).meta.slug, body.data.monthlyUsd);
    res.status(204).end();
  });

  r.get('/apps/:slug/prompts', appAdmin, (req, res) => {
    const { meta, result } = appOf(req);
    res.json({ prompts: Object.keys(result.prompts ?? {}).map((key) => ({ key, versions: listPromptVersions(db, meta.slug, key) })) });
  });

  const unknownPrompt = (res: Response, meta: AppMeta, key: string) =>
    fail(res, 404, 'unknown-prompt', `No prompt "${key}" in ${meta.slug}. Pick a prompt from the list.`);

  r.post('/apps/:slug/prompts/:key', appAdmin, (req, res) => {
    const { meta, result } = appOf(req);
    const key = param(req, 'key');
    if (!isPromptKey(result, key)) return unknownPrompt(res, meta, key);
    const body = PromptBody.safeParse(req.body);
    if (!body.success) return bad(res, `Send { body } with the prompt text (1-${MAX_PROMPT_CHARS} characters).`);
    res.status(201).json(createPromptVersion(db, meta.slug, key, body.data.body, actor(res).id));
  });

  r.post('/apps/:slug/prompts/:key/activate', appAdmin, (req, res) => {
    const { meta, result } = appOf(req);
    const key = param(req, 'key');
    if (!isPromptKey(result, key)) return unknownPrompt(res, meta, key);
    const body = VersionBody.safeParse(req.body);
    if (!body.success) return bad(res, 'Send { version } as a whole number ≥ 1.');
    if (!listPromptVersions(db, meta.slug, key).some((v) => v.version === body.data.version)) {
      return fail(res, 404, 'unknown-version', `Prompt "${key}" has no version ${body.data.version}. Pick a version from the list.`);
    }
    activatePromptVersion(db, meta.slug, key, body.data.version);
    res.status(204).end();
  });

  r.post('/apps/:slug/prompts/:key/test', appAdmin, async (req, res) => {
    const { meta, result } = appOf(req);
    const key = param(req, 'key');
    if (!isPromptKey(result, key)) return unknownPrompt(res, meta, key);
    const body = PromptBody.safeParse(req.body);
    if (!body.success) return bad(res, `Send { body } with the draft prompt text (1-${MAX_PROMPT_CHARS} characters).`);
    const ai = createAppAi({ platformDb: db, meta, callModel: deps.callModel, log });
    const userId = actor(res).id;
    const results: { scenarioId: string; title: string; kind: ScenarioKind; text: string }[] = [];
    for (const s of result.scenarios ?? []) {
      try {
        const out = await ai.run(s.task, { userId, locale: s.locale, preamble: s.preamble, system: s.system, messages: s.messages, promptOverride: body.data.body });
        results.push({ scenarioId: s.id, title: s.title, kind: out.kind, text: out.kind === 'ok' ? out.text : '' });
      } catch (err) {
        if (!(err instanceof AiError)) log.error('prompt scenario failed', { app: meta.slug, scenarioId: s.id, errorName: err instanceof Error ? err.name : 'NonError' });
        results.push({ scenarioId: s.id, title: s.title, kind: 'error', text: SCENARIO_ERROR_TEXT[err instanceof AiError ? err.code : 'internal'] });
      }
    }
    res.json({ results });
  });

  r.delete('/users/:userId', async (req, res) => {
    const u = sessionUser(res.locals);
    if (!u) return fail(res, 401, 'signed-out', 'Sign in first.');
    if (!isSuperadmin(u)) return fail(res, 403, 'forbidden', 'Only the superadmin deletes users. Ask them to remove this account.');
    const params = UserIdParam.safeParse(req.params);
    if (!params.success) return bad(res, 'Put a user id in the path.');
    const target = db.prepare('SELECT role FROM user WHERE id = ?').get(params.data.userId) as { role: string | null } | undefined;
    if (!target) return fail(res, 404, 'not-found', 'No user with this id. Reload the member list.');
    if (target.role === 'admin') {
      return fail(res, 403, 'superadmin', 'Superadmin accounts cannot be deleted here, so the admin pages always keep an owner. Delete a regular user instead.');
    }
    try {
      await deleteEverywhere(loaded, db, deps.auth, params.data.userId);
    } catch (err) {
      if (!sendUserDeletionError(res, err)) throw err;
      return;
    }
    res.status(204).end();
  });

  return r;
}
