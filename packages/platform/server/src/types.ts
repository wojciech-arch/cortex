import type { RequestHandler, Response, Router } from 'express';
import type { AppMeta, Locale, Logger, PublicUser } from '@cortex/platform-core';
import type { Db, Migration } from '@cortex/platform-db';
import type { AiMessage, AppAi } from '@cortex/platform-ai';

export interface CortexUser { id: string; name: string; isSuperadmin: boolean; isAnonymous: boolean; appRole: string | null }
export interface AiScenario { id: string; title: string; task: string; locale: Locale; system: string; messages: AiMessage[] }
export interface AppServerContext {
  meta: AppMeta;
  db: Db;
  ai: AppAi;
  /** 401 if signed out, 403 if role missing; sets res.locals.cortexUser. */
  requireRole(role: string): RequestHandler;
  /** Only after requireRole. */
  currentUser(res: Response): CortexUser;
  users: { lookup(ids: readonly string[]): PublicUser[] };
  log: Logger;
}
export interface AppServerResult {
  router: Router;
  migrations: readonly Migration[];
  /** Default prompt bodies by key. */
  prompts?: Readonly<Record<string, string>>;
  scenarios?: readonly AiScenario[];
  onUserDeleted?(userId: string): void;
}
export type AppServer = (ctx: AppServerContext) => AppServerResult;
export interface AppServerModule { meta: unknown; server: AppServer }
export interface RegistryEntry { slug: string; load: () => Promise<AppServerModule> }
