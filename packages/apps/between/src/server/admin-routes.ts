import { Router } from 'express';
import type { AppServerContext } from '@cortex/platform-server';
import { STORY_MAX_ATTEMPTS } from './types';

export function adminRouter(ctx: AppServerContext, now: () => Date = () => new Date()): Router {
  const { db } = ctx;
  const r = Router();
  r.use(ctx.requireRole('admin'));

  const count = (sql: string, ...params: string[]): number => db.prepare(sql).pluck().get(...params) as number;

  r.get('/stats', (_req, res) => {
    const discussions = (state: string) => count('SELECT count(*) FROM discussion WHERE state = ?', state);
    const rounds = (state: string) => count('SELECT count(*) FROM round WHERE state = ?', state);
    const dayStart = new Date(now());
    dayStart.setUTCHours(0, 0, 0, 0);
    res.json({
      discussions: { waiting: discussions('waiting'), active: discussions('active'), closed: discussions('closed') },
      rounds: { active: rounds('active'), revealing: rounds('revealing'), revealed: rounds('revealed'), blocked: rounds('blocked') },
      storyFailures: count("SELECT count(*) FROM round WHERE state = 'revealing' AND story_attempts >= ?", String(STORY_MAX_ATTEMPTS)),
      aiTurnsToday: count("SELECT count(*) FROM message WHERE role = 'assistant' AND created_at >= ?", dayStart.toISOString()),
    });
  });

  return r;
}
