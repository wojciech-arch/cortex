import { Router, type NextFunction, type Request, type Response } from 'express';
import { z } from 'zod';
import { LOCALES } from '@cortex/platform-core';
import { AiError } from '@cortex/platform-ai';
import type { AppServerContext } from '@cortex/platform-server';
import { queueCaseFileUpdate } from './casefile-update';
import {
  addUserMessage, askClosing, assertSideA, claimInvite, closeDiscussion, createDiscussion, currentInviteId, currentRound, getView, listForUser, markDone,
  openNextRound, ownTranscript, participantOf, replaceInvite, roundContext, undoDone,
} from './discussions';
import { interviewTurn, type InterviewResult } from './interview';
import { CLOSING_QUESTION } from './prompts';
import { ensureStory } from './story';
import { suggestTopic } from './topic';
import { DiscussionError, type DiscussionErrorCode, INVITE_DAYS, MESSAGE_MAX, STORY_MAX_ATTEMPTS, TOPIC_MAX, type Side } from './types';

const STATUS: Record<DiscussionErrorCode, number> = {
  'not-found': 404, 'invite-invalid': 404, invalid: 400,
  closed: 409, blocked: 409, 'not-active': 409, done: 409, 'not-done': 409, 'turn-cap': 409, 'closing-first': 409,
  'invite-used': 409, 'already-in': 409, 'no-next-round': 409, 'nothing-to-retry': 409, 'in-progress': 409,
  'invite-expired': 410, 'invite-own': 403,
};

const Locale$ = z.enum(LOCALES);
const IdParam = z.string().min(1).max(64);
const Topic = z.string().trim().min(3, 'topic: write at least 3 characters').max(TOPIC_MAX, `topic: keep it under ${TOPIC_MAX} characters`);
const CreateBody = z.object({ topic: Topic, locale: Locale$ });
const ClaimBody = z.object({ token: z.string().min(10, 'token: the invitation link is incomplete').max(500, 'token: the invitation link is too long'), locale: Locale$ });
const MessageBody = z.object({
  text: z.string().trim().min(1, 'text: write a message first').max(MESSAGE_MAX, `text: keep it under ${MESSAGE_MAX} characters, or split it into two messages`),
  closer: z.boolean().optional(),
});
const TopicBody = z.object({ topic: Topic, locale: Locale$ });
const RetryBody = z.object({ closer: z.boolean().optional() });

function parse<T>(schema: z.ZodType<T, z.ZodTypeDef, unknown>, input: unknown, hint: string): T {
  const r = schema.safeParse(input);
  if (r.success) return r.data;
  const issues = r.error.issues.map((i) => i.message.startsWith(`${i.path.join('.')}:`) ? i.message : `${i.path.join('.') || 'body'}: ${i.message}`).join('; ');
  throw new DiscussionError('invalid', `${issues}. ${hint}`);
}

const idOf = (req: Request): string => parse(IdParam, req.params['id'], 'The discussion id in the URL is invalid.');

export function userRouter(ctx: AppServerContext, now: () => Date = () => new Date()): Router {
  const { db } = ctx;
  const deps = { db, ai: ctx.ai, log: ctx.log };
  const r = Router();
  r.use(ctx.requireRole('member'));
  const uid = (res: Response): string => ctx.currentUser(res).id;

  const pending = new Map<string, Promise<InterviewResult>>();
  const turnKey = (discussionId: string, userId: string): { key: string; roundId: string; side: Side } => {
    const side = participantOf(db, discussionId, userId).side;
    const roundId = currentRound(db, discussionId).id;
    return { key: `${roundId}:${side}`, roundId, side };
  };
  const interview = (discussionId: string, userId: string, closer = false): Promise<InterviewResult> => {
    const { key } = turnKey(discussionId, userId);
    const running = pending.get(key);
    if (running) return running;
    const job = interviewTurn(deps, { discussionId, userId, now: now(), closer }).finally(() => { pending.delete(key); });
    pending.set(key, job);
    return job;
  };
  const refuseWhileRunning = (discussionId: string, userId: string, message: string): void => {
    if (pending.has(turnKey(discussionId, userId).key)) throw new DiscussionError('in-progress', message);
  };

  const storyIfDue = (discussionId: string): void => {
    const round = currentRound(db, discussionId);
    if (round.state !== 'revealing') return;
    const rc = roundContext(db, round.id);
    if (rc.closed || rc.storyAttempts >= STORY_MAX_ATTEMPTS) return;
    void ensureStory(deps, { discussionId, roundId: round.id, now });
  };

  r.get('/discussions', (_req, res) => { res.json({ discussions: listForUser(db, uid(res)) }); });

  r.post('/discussions', (req, res) => {
    const b = parse(CreateBody, req.body, 'Send { topic: 3 to 200 characters, locale: "pl" | "en" }.');
    const expiresAt = new Date(now().getTime() + INVITE_DAYS * 86_400_000);
    const inv = ctx.invites.create({ label: 'Between words invitation', expiresAt, createdBy: uid(res) });
    try {
      const { id } = createDiscussion(db, { userId: uid(res), topic: b.topic, locale: b.locale, inviteId: inv.id, inviteExpiresAt: expiresAt }, now());
      res.status(201).json({ id, inviteUrl: inv.url });
    } catch (e) {
      ctx.invites.revoke(inv.id);
      throw e;
    }
  });

  r.get('/discussions/:id', (req, res) => {
    const id = idOf(req);
    const view = getView(db, id, uid(res));
    if (view.state !== 'closed') storyIfDue(id);
    res.json(view);
  });

  r.get('/discussions/:id/invite', (req, res) => {
    const inviteId = currentInviteId(db, idOf(req), uid(res), now());
    res.setHeader('cache-control', 'no-store');
    res.json({ url: inviteId === null ? null : ctx.invites.url(inviteId) });
  });

  r.post('/discussions/:id/invite', (req, res) => {
    const id = idOf(req);
    assertSideA(db, id, uid(res));
    const expiresAt = new Date(now().getTime() + INVITE_DAYS * 86_400_000);
    const inv = ctx.invites.create({ label: 'Between words invitation', expiresAt, createdBy: uid(res) });
    try {
      const { revokedId } = replaceInvite(db, id, uid(res), { id: inv.id, expiresAt }, now());
      if (revokedId !== null) ctx.invites.revoke(revokedId);
    } catch (e) {
      ctx.invites.revoke(inv.id);
      throw e;
    }
    res.setHeader('cache-control', 'no-store');
    res.json({ url: inv.url });
  });

  r.post('/invites/claim', (req, res) => {
    const b = parse(ClaimBody, req.body, 'Send { token, locale: "pl" | "en" }.');
    const inviteId = ctx.invites.idForToken(b.token);
    const { discussionId } = claimInvite(db, { inviteId, userId: uid(res), locale: b.locale }, now());
    if (inviteId !== null) ctx.invites.revoke(inviteId);
    res.json({ discussionId });
  });

  r.post('/discussions/:id/messages', async (req, res) => {
    const b = parse(MessageBody, req.body, 'Send { text: 1 to 4000 characters, closer?: true | false }.');
    const id = idOf(req);
    refuseWhileRunning(id, uid(res), 'Your previous answer is still being processed. Wait for the question, then send your next answer.');
    const saved = addUserMessage(db, id, uid(res), b.text, now());
    void queueCaseFileUpdate(deps, { roundId: saved.roundId, side: saved.side, now });
    res.json(await interview(id, uid(res), b.closer === true));
  });

  r.post('/discussions/:id/retry', async (req, res) => {
    const b = parse(RetryBody, req.body ?? {}, 'Send nothing, or { closer: true | false }.');
    const id = idOf(req);
    const userId = uid(res);
    const me = participantOf(db, id, userId);
    const last = ownTranscript(db, currentRound(db, id).id, me.side).at(-1);
    if (!last || last.role !== 'user') {
      throw new DiscussionError('nothing-to-retry', 'There is no unanswered message to retry. Write your next answer instead.');
    }
    if (getView(db, id, userId).mine === 'done') {
      throw new DiscussionError('done', 'You have already said it for this round. Press "Undo" if you want to add more.');
    }
    res.json(await interview(id, userId, b.closer === true));
  });

  r.post('/discussions/:id/closing', (req, res) => {
    const id = idOf(req);
    const me = participantOf(db, id, uid(res));
    res.json({ message: askClosing(db, id, uid(res), CLOSING_QUESTION[me.locale], now()) });
  });

  r.post('/discussions/:id/done', (req, res) => {
    const id = idOf(req);
    refuseWhileRunning(id, uid(res), 'Your last answer is still being processed. Wait for the question, then press "I have said it" again.');
    const { bothDone, roundId } = markDone(db, id, uid(res), now());
    if (bothDone) void ensureStory(deps, { discussionId: id, roundId, now });
    res.json({ bothDone });
  });

  r.delete('/discussions/:id/done', (req, res) => { undoDone(db, idOf(req), uid(res)); res.status(204).end(); });
  r.post('/discussions/:id/close', (req, res) => {
    const { revokedInviteIds } = closeDiscussion(db, idOf(req), uid(res), now());
    for (const inviteId of revokedInviteIds) ctx.invites.revoke(inviteId);
    res.status(204).end();
  });
  r.post('/discussions/:id/rounds', (req, res) => {
    res.status(201).json({ n: openNextRound(db, idOf(req), uid(res), now()).n });
  });

  r.post('/topic-suggestion', async (req, res) => {
    const b = parse(TopicBody, req.body, 'Send { topic: 3 to 200 characters, locale: "pl" | "en" }.');
    const result = await suggestTopic(ctx.ai, { userId: uid(res), locale: b.locale, topic: b.topic });
    res.json(result.kind === 'crisis' ? { crisis: true } : { suggestion: result.suggestion });
  });

  r.use((err: unknown, _req: Request, res: Response, next: NextFunction) => {
    if (res.headersSent) { next(err); return; }
    if (err instanceof DiscussionError) { res.status(STATUS[err.code]).json({ code: err.code, message: err.message }); return; }
    if (err instanceof AiError && err.code === 'budget') {
      res.status(503).json({ code: 'ai-budget', message: 'The interviewer has reached its monthly budget. Try again later or ask the admin to raise it.' });
      return;
    }
    if (err instanceof AiError && err.code === 'user-quota') {
      res.status(429).json({ code: 'ai-user-quota', message: "You have reached today's limit. You can continue tomorrow." });
      return;
    }
    if (err instanceof AiError && err.code === 'unavailable') {
      res.status(503).json({ code: 'ai-unavailable', message: 'The interviewer is unavailable right now. Your answer is saved; press Try again.' });
      return;
    }
    ctx.log.error('between request failed', { error: err instanceof Error ? err.name : 'unknown' });
    res.status(500).json({ code: 'internal', message: 'Something went wrong on our side. Try again in a moment; if it keeps happening, tell the admin.' });
  });

  return r;
}
