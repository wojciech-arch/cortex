import { Router } from 'express';
import type { HostDeps } from '../create-host';
import type { LoadedApp } from '../loader';

export function adminRoutes(_loaded: readonly LoadedApp[], _deps: HostDeps): Router {
  return Router();
}
