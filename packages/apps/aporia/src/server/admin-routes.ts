import { Router, type NextFunction, type Request, type Response } from 'express';
import { z } from 'zod';
import { LOCALES } from '@cortex/platform-core';
import type { AppServerContext } from '@cortex/platform-server';
import {
  AdminError, MAX_SLOTS, addSlot, createCard, createSpread, getAdminCard, listCardSymbols, listAdminCards, listAdminSpreads, deckProgress, saveCard, saveCardText, saveSpreadTexts,
  setCardStatus, setSlotStatus, setSpreadStatus, stats, type Actor,
} from './admin';
import { RuleEdgeError, RuleNotFoundError, SAFEGUARDS, createRule, listAdminRules, moveRule, saveRuleText, setRuleStatus, updateRule } from './rules';
import { SettingsError, getMainLanguage, getSettings, setMainLanguage, setSettings } from './settings';
import { TranslationError } from './translations';

const ADMIN_STATUS: Record<AdminError['code'], number> = {
  invalid: 400, 'not-found': 404, precondition: 409, 'main-required': 400, 'positions-required': 400, 'too-many-slots': 400, 'last-slot': 409,
  'number-taken': 409, 'bad-symbol': 400, 'last-card': 409, 'last-spread': 409,
};

const Field = z.string().max(4000);
const Optional = Field.nullable().default(null);
const Text = z.object({
  name: Field, subtitle: Field, archetype: Optional, essence: Optional, potential: Optional, shadow: Optional,
  question: Field, move: Optional, authorNotes: Optional,
}).strict();
const CardBody = z.object({
  group: z.enum(['arcana', 'axiom', 'major', 'water', 'air', 'fire', 'earth']),
  number: z.number().int().min(1).max(99).nullable(),
  texts: z.object({ pl: Text.optional(), en: Text.optional() }).strict(),
  imageId: z.string().max(64).nullable().optional(),
}).strict();
// imageId is checked against the allowed list in createCard, so an unknown id gets the bad-symbol code, not a bare 400.
const NewCardBody = z.object({
  group: z.enum(['arcana', 'axiom']), number: z.number().int().nullable().default(null), texts: Text, imageId: z.string().max(64).nullable().default(null),
}).strict();
const Status = z.object({ status: z.enum(['draft', 'published', 'retired']) }).strict();
const SpreadName = z.string().max(80);
const SlotLabel = z.string().max(80);
const SlotBody = z.object({ label: SlotLabel, meaning: Field }).strict();
const SpreadBody = z.object({
  name: SpreadName, purpose: Field,
  positions: z.array(SlotBody.extend({ idx: z.number().int().min(0) }).strict()).min(1).max(MAX_SLOTS),
}).strict();
// Counts are checked in createSpread, so 0 or 11 positions get the positions-required / too-many-slots codes, not a bare 400.
const NewSpreadBody = z.object({ name: SpreadName, purpose: Field, positions: z.array(SlotBody).max(100) }).strict();
const SpreadStatusBody = z.object({ status: z.enum(['draft', 'published', 'archived']) }).strict();
const SlotStatusBody = z.object({ status: z.enum(['active', 'archived']) }).strict();
const SlotIdxParam = z.coerce.number().int().min(0);
const SettingsBody = z.object({
  sessionsPerDay: z.number().int(), dialogTurns: z.number().int(), checkinDays: z.number().int(), mainLanguage: z.enum(LOCALES),
}).partial().strict();
const RuleBody = z.object({ title: z.string().trim().min(1).max(80), body: z.string().trim().min(1).max(1500) }).strict();
const NewRuleBody = RuleBody.extend({ kind: z.enum(['principle', 'manifest']) }).strict();
const MoveBody = z.object({ direction: z.enum(['up', 'down']) }).strict();
const RuleStatusBody = z.object({ status: z.enum(['active', 'archived']) }).strict();
const RuleTextBody = z.object({ title: z.string().max(80), body: z.string().max(1500) }).strict();
const RuleIdParam = z.string().min(1).max(64);
const CardIdParam = z.string().regex(/^[a-z][a-z0-9-]{1,40}$/, 'card id must be lowercase letters, digits and hyphens');
const SpreadIdParam = z.coerce.number().int().min(1);
const LocaleParam = z.enum(LOCALES);

const cardId = (req: Request): string => CardIdParam.parse(req.params['id']);
const spreadId = (req: Request): number => SpreadIdParam.parse(req.params['id']);
const slotIdx = (req: Request): number => SlotIdxParam.parse(req.params['idx']);

export function adminRouter(ctx: AppServerContext, now: () => Date = () => new Date()): Router {
  const { db } = ctx;
  const r = Router();
  r.use(ctx.requireRole('admin'));

  const actor = (res: Response): Actor => {
    const user = ctx.currentUser(res);
    return { id: user.id, name: user.name };
  };

  r.get('/cards', (_req, res) => { res.json({ cards: listAdminCards(db), progress: deckProgress(db), mainLanguage: getMainLanguage(db) }); });
  r.get('/cards/symbols', (_req, res) => { res.json({ symbols: listCardSymbols() }); });
  r.post('/cards', (req, res) => { res.status(201).json(createCard(db, NewCardBody.parse(req.body), actor(res), now())); });
  r.get('/cards/:id', (req, res) => {
    const c = getAdminCard(db, cardId(req));
    if (!c) throw new AdminError('not-found', 'No such card. Check the id or create it first.');
    res.json({ ...c, mainLanguage: getMainLanguage(db) });
  });
  r.put('/cards/:id', (req, res) => {
    const b = CardBody.parse(req.body);
    res.json(saveCard(db, { id: cardId(req), group: b.group, number: b.number, texts: b.texts, imageId: b.imageId }, actor(res), now()));
  });
  r.put('/cards/:id/texts/:locale', (req, res) => {
    saveCardText(db, cardId(req), LocaleParam.parse(req.params['locale']), Text.parse(req.body), actor(res), now());
    res.status(204).end();
  });
  r.post('/cards/:id/status', (req, res) => { setCardStatus(db, cardId(req), Status.parse(req.body).status, actor(res), now()); res.status(204).end(); });

  r.get('/spreads', (_req, res) => { res.json({ spreads: listAdminSpreads(db), mainLanguage: getMainLanguage(db) }); });
  r.post('/spreads', (req, res) => { res.status(201).json(createSpread(db, NewSpreadBody.parse(req.body), actor(res), now())); });
  r.put('/spreads/:id/texts/:locale', (req, res) => {
    saveSpreadTexts(db, spreadId(req), LocaleParam.parse(req.params['locale']), SpreadBody.parse(req.body), actor(res), now());
    res.status(204).end();
  });
  r.post('/spreads/:id/status', (req, res) => {
    setSpreadStatus(db, spreadId(req), SpreadStatusBody.parse(req.body).status, actor(res), now());
    res.status(204).end();
  });
  r.post('/spreads/:id/slots', (req, res) => { res.status(201).json(addSlot(db, spreadId(req), SlotBody.parse(req.body), actor(res), now())); });
  r.post('/spreads/:id/slots/:idx/status', (req, res) => {
    setSlotStatus(db, spreadId(req), slotIdx(req), SlotStatusBody.parse(req.body).status, actor(res), now());
    res.status(204).end();
  });

  const allSettings = () => ({ ...getSettings(db), mainLanguage: getMainLanguage(db) });
  r.get('/settings', (_req, res) => { res.json(allSettings()); });
  r.put('/settings', (req, res) => {
    const { mainLanguage, ...numbers } = SettingsBody.parse(req.body);
    const patch = Object.fromEntries(Object.entries(numbers).filter(([, v]) => v !== undefined));
    // One transaction: a refused main language must not leave the number changes of the same save behind.
    db.transaction(() => {
      setSettings(db, patch);
      if (mainLanguage !== undefined) setMainLanguage(db, mainLanguage);
    })();
    res.json(allSettings());
  });
  r.get('/rules', (_req, res) => { res.json({ safeguards: [...SAFEGUARDS], rules: listAdminRules(db), mainLanguage: getMainLanguage(db) }); });
  r.post('/rules', (req, res) => {
    const user = ctx.currentUser(res);
    res.status(201).json(createRule(db, NewRuleBody.parse(req.body), user.id, now(), user.name));
  });
  r.post('/rules/:id/move', (req, res) => {
    const user = ctx.currentUser(res);
    moveRule(db, RuleIdParam.parse(req.params['id']), MoveBody.parse(req.body).direction, user.id, now(), user.name);
    res.status(204).end();
  });
  r.post('/rules/:id/status', (req, res) => {
    const user = ctx.currentUser(res);
    setRuleStatus(db, RuleIdParam.parse(req.params['id']), RuleStatusBody.parse(req.body).status, user.id, now(), user.name);
    res.status(204).end();
  });
  r.put('/rules/:id/texts/:locale', (req, res) => {
    const user = ctx.currentUser(res);
    saveRuleText(db, RuleIdParam.parse(req.params['id']), LocaleParam.parse(req.params['locale']), RuleTextBody.parse(req.body), user.id, now(), user.name);
    res.status(204).end();
  });
  r.put('/rules/:id', (req, res) => {
    const user = ctx.currentUser(res);
    res.json(updateRule(db, RuleIdParam.parse(req.params['id']), RuleBody.parse(req.body), user.id, now(), user.name));
  });

  r.get('/stats', (_req, res) => { res.json(stats(db, now())); });

  r.use((err: unknown, _req: Request, res: Response, next: NextFunction) => {
    if (res.headersSent) { next(err); return; }
    if (err instanceof AdminError) { res.status(ADMIN_STATUS[err.code]).json({ code: err.code, message: err.message }); return; }
    if (err instanceof RuleNotFoundError) { res.status(404).json({ code: 'not-found', message: err.message }); return; }
    if (err instanceof RuleEdgeError) { res.status(409).json({ code: err.code, message: err.message }); return; }
    if (err instanceof SettingsError) { res.status(400).json({ code: 'invalid', message: err.message }); return; }
    if (err instanceof TranslationError) { res.status(409).json({ code: err.code, message: err.message, ids: err.ids, total: err.total }); return; }
    if (err instanceof z.ZodError) {
      const issues = err.issues.map((i) => `${i.path.join('.') || 'value'}: ${i.message}`).join('; ');
      res.status(400).json({ code: 'bad-request', message: `The request is not valid (${issues}). Fix these fields and try again.` });
      return;
    }
    ctx.log.error('aporia admin request failed', { error: err instanceof Error ? err.name : 'unknown' });
    res.status(500).json({ code: 'internal', message: 'Something went wrong on our side. Try again in a moment; if it keeps happening, check the server log.' });
  });
  return r;
}
