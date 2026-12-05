import type { RequestHandler } from 'express';
import { fromNodeHeaders } from 'better-auth/node';
import type { CortexAuth } from '@cortex/platform-auth';

export interface SessionUser { id: string; name: string; role: string | null }

export function sessionMiddleware(auth: CortexAuth): RequestHandler {
  return async (req, res, next) => {
    try {
      const { headers, response: s } = await auth.api.getSession({ headers: fromNodeHeaders(req.headers), returnHeaders: true });
      for (const cookie of headers.getSetCookie()) res.append('Set-Cookie', cookie);
      res.locals['sessionUser'] = s ? ({ id: s.user.id, name: s.user.name, role: typeof s.user.role === 'string' ? s.user.role : null } satisfies SessionUser) : null;
      next();
    } catch (err) {
      next(err);
    }
  };
}

export function sessionUser(locals: Record<string, unknown>): SessionUser | null {
  const v = locals['sessionUser'];
  return v && typeof v === 'object' && 'id' in v ? (v as SessionUser) : null;
}
