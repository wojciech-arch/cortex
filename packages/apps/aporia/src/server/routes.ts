import { Router, type NextFunction, type Request, type Response } from 'express';
import { z } from 'zod';
import { LOCALES, type Locale } from '@cortex/platform-core';
import { AiError } from '@cortex/platform-ai';
import type { AppServerContext } from '@cortex/platform-server';
import { DeckError, drawableCardIds, listPublishedSpreads } from './deck';
import { InsightExistsError, atlasInsight } from './atlas-insight';
import { DIALOG_MODES, dialogTurn } from './dialog';
import { listManifest } from './rules';
import {
  SessionError, answerCheckin, closeSession, closeStaleSessions, createSession, deleteSession, dueCheckins,
  exportJournal, getSessionDetail, listJournal, revealCard, sessionsCreatedToday, updateCard, type CardPatch,
} from './sessions';
import { getMainLanguage, getSettings } from './settings';
import { deckFallback } from './translations';

const SESSION_STATUS: Record<SessionError['code'], number> = {
  'not-found': 404, 'daily-limit': 429, 'situation-length': 400, 'bad-position': 400, 'bad-request': 400, invalid: 400, 'spread-needs-two': 400,
  closed: 409, 'turn-limit': 409, busy: 409, 'not-revealed': 409, 'same-mode': 409, 'insight-exists': 409,
};

const Locale$ = z.enum(LOCALES);
const IdParam = z.string().min(1).max(64);
const PosParam = z.coerce.number().int().min(0);
const Text = z.string().trim();

const CreateBody = z.object({
  situation: z.string().trim().min(20, 'situation: write at least 20 characters').max(2000, 'situation: keep it under 2000 characters'),
  spreadSlug: z.string().min(1).max(60),
  locale: Locale$,
});
const DialogBody = z.object({
  mode: z.enum(DIALOG_MODES),
  text: Text.min(1, 'text: write a message').max(2000, 'text: keep it under 2000 characters').optional(),
});
const PatchBody = z.object({ insight: z.string().max(300).nullable().optional(), moveAccepted: z.boolean().optional(), rejected: z.boolean().optional() });
const CheckinBody = z.object({ note: z.string().max(2000).nullable() });
const LocaleQuery = z.object({ locale: Locale$.default('pl') });

function parse<T>(schema: z.ZodType<T, z.ZodTypeDef, unknown>, input: unknown, hint: string): T {
  const r = schema.safeParse(input);
  if (r.success) return r.data;
  const issues = r.error.issues.map((i) => `${i.path.join('.') || 'value'}: ${i.message}`).join('; ');
  const tooShort = r.error.issues.some((i) => i.path[0] === 'situation' && (i.code === 'too_small' || i.code === 'too_big'));
  if (tooShort && r.error.issues.every((i) => i.path[0] === 'situation')) {
    throw new SessionError('situation-length', 'Describe the situation in 20 to 2000 characters.');
  }
  throw new SessionError('bad-request', `${hint} (${issues})`);
}

const localeOf = (req: Request): Locale => parse(LocaleQuery, req.query, 'Use ?locale=pl or ?locale=en').locale;
const idOf = (req: Request): string => parse(IdParam, req.params['id'], 'The session id in the URL is invalid');
const posOf = (req: Request): number => parse(PosParam, req.params['pos'], 'Card position must be a whole number, 0 or higher');

export function userRouter(ctx: AppServerContext, now: () => Date = () => new Date()): Router {
  const { db } = ctx;
  const r = Router();
  // Public on purpose: the signed-out landing and the first-visit notice show the manifest before anyone joins.
  r.get('/manifest', (_req, res) => {
    res.setHeader('cache-control', 'no-cache');
    res.json({ manifest: listManifest(db) });
  });
  r.use(ctx.requireRole('member'));
  const uid = (res: Response) => ctx.currentUser(res).id;

  r.get('/home', (req, res) => {
    const userId = uid(res);
    const locale = localeOf(req);
    closeStaleSessions(db, userId, now());
    const open = db.prepare(`SELECT id FROM session WHERE user_id = ? AND status = 'open' ORDER BY created_at DESC LIMIT 1`).pluck().get(userId);
    res.json({
      spreads: listPublishedSpreads(db, locale),
      drawableCount: drawableCardIds(db, locale).length,
      openSessionId: typeof open === 'string' ? open : null,
      checkins: dueCheckins(db, userId, now(), locale),
      sessionsLeftToday: Math.max(0, getSettings(db).sessionsPerDay - sessionsCreatedToday(db, userId, now())),
      manifest: listManifest(db, locale),
      contentLanguage: getMainLanguage(db),
      fallback: deckFallback(db, locale),
    });
  });

  r.post('/sessions', (req, res) => {
    const b = parse(CreateBody, req.body, 'Send { situation, spreadSlug, locale: "pl" | "en" }');
    res.status(201).json(createSession(db, { userId: uid(res), locale: b.locale, situation: b.situation, spreadSlug: b.spreadSlug }, now()));
  });
  r.get('/sessions/:id', (req, res) => { res.json(getSessionDetail(db, uid(res), idOf(req))); });
  r.post('/sessions/:id/cards/:pos/reveal', (req, res) => {
    revealCard(db, uid(res), idOf(req), posOf(req), now());
    res.status(204).end();
  });
  r.post('/sessions/:id/dialog', async (req, res) => {
    const b = parse(DialogBody, req.body, 'Send { mode: "self" | "spread" | "confront" | "situation", text?: string (1 to 2000 characters) }');
    res.json(await dialogTurn(db, ctx.ai, uid(res), idOf(req), b.mode, b.text ?? null, now()));
  });
  r.post('/sessions/:id/cards/:pos/atlas-insight', async (req, res) => {
    const result = await atlasInsight(db, ctx.ai, uid(res), idOf(req), posOf(req), now());
    res.json(result.kind === 'crisis' ? { crisis: true } : { text: result.text });
  });
  r.patch('/sessions/:id/cards/:pos', (req, res) => {
    const b = parse(PatchBody, req.body, 'Send { insight?: string (max 300) | null, moveAccepted?: boolean, rejected?: boolean }');
    const patch: CardPatch = {};
    if (b.insight !== undefined) patch.insight = b.insight;
    if (b.moveAccepted !== undefined) patch.moveAccepted = b.moveAccepted;
    if (b.rejected !== undefined) patch.rejected = b.rejected;
    updateCard(db, uid(res), idOf(req), posOf(req), patch, now());
    res.status(204).end();
  });
  r.post('/sessions/:id/close', (req, res) => { closeSession(db, uid(res), idOf(req), now()); res.status(204).end(); });
  r.delete('/sessions/:id', (req, res) => { deleteSession(db, uid(res), idOf(req)); res.status(204).end(); });

  r.get('/journal', (req, res) => { res.json({ items: listJournal(db, uid(res), localeOf(req)) }); });
  r.get('/journal/export', (_req, res) => {
    res.setHeader('content-disposition', 'attachment; filename="aporia-journal.json"');
    res.json(exportJournal(db, uid(res)));
  });
  r.post('/checkins/:id/:pos', (req, res) => {
    const b = parse(CheckinBody, req.body, 'Send { note: string (max 2000) | null }');
    answerCheckin(db, uid(res), idOf(req), posOf(req), b.note, now());
    res.status(204).end();
  });

  r.use((err: unknown, _req: Request, res: Response, next: NextFunction) => {
    if (res.headersSent) { next(err); return; }
    if (err instanceof SessionError) { res.status(SESSION_STATUS[err.code]).json({ code: err.code, message: err.message, ...(err instanceof InsightExistsError ? { text: err.text } : {}) }); return; }
    if (err instanceof DeckError) { res.status(409).json({ code: err.code, message: err.message }); return; }
    if (err instanceof AiError && err.code === 'budget') {
      res.status(503).json({ code: 'ai-budget', message: err.message });
      return;
    }
    if (err instanceof AiError && err.code === 'user-quota') {
      res.status(429).json({ code: 'ai-user-quota', message: "You have used today's guide replies. Come back tomorrow." });
      return;
    }
    if (err instanceof AiError && err.code === 'unavailable') {
      res.status(503).json({ code: 'ai-unavailable', message: 'The guide is unavailable right now. Try again in a moment.' });
      return;
    }
    ctx.log.error('aporia request failed', { error: err instanceof Error ? err.name : 'unknown', aiCode: err instanceof AiError ? err.code : undefined });
    res.status(500).json({ code: 'internal', message: 'Something went wrong on our side. Try again in a moment; if it keeps happening, tell the admin.' });
  });

  return r;
}
