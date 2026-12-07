import type { RequestHandler, Response, Router } from 'express';
import type { AppMeta, Locale, Logger, PublicUser } from '@cortex/platform-core';
import type { Db, Migration } from '@cortex/platform-db';
import type { AiMessage, AppAi } from '@cortex/platform-ai';

export interface CortexUser { id: string; name: string; isSuperadmin: boolean; isAnonymous: boolean; appRole: string | null }
/** `preamble` is passed to `ai.run` like a real turn's, so a test run sees the same system-text order. */
export interface AiScenario { id: string; title: string; task: string; locale: Locale; preamble?: string; system: string; messages: AiMessage[] }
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
export interface AppServerContext {
  meta: AppMeta;
  db: Db;
  ai: AppAi;
  /** 401 if signed out, 403 if role missing; sets res.locals.cortexUser. Throws at definition time if `role` is not in meta.roles. */
  requireRole(role: string): RequestHandler;
  /** Only after requireRole. */
  currentUser(res: Response): CortexUser;
  users: { lookup(ids: readonly string[]): PublicUser[] };
  invites: AppInvites;
  log: Logger;
}
export interface AppServerResult {
  router: Router;
  migrations: readonly Migration[];
  /** Default prompt bodies by key. */
  prompts?: Readonly<Record<string, string>>;
  scenarios?: readonly AiScenario[];
  /**
   * Remove the user's data from the app DB. Must be idempotent: when any app's cleanup throws, the platform user is kept
   * and the deletion is retried later, which calls every app's onUserDeleted again.
   */
  onUserDeleted?(userId: string): void;
}
export type AppServer = (ctx: AppServerContext) => AppServerResult;
export interface AppServerModule { meta: unknown; server: AppServer }
export interface RegistryEntry { slug: string; load: () => Promise<AppServerModule> }
