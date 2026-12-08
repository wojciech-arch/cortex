import { AiError, type AiRunInput, type AiRunResult } from '@cortex/platform-ai';
import request from 'supertest';
import { afterEach, describe, expect, it } from 'vitest';
import { emptyCaseFile, type CaseFile } from '../src/server/casefile';
import type { Story } from '../src/server/story';
import { fakeAi } from './fake-ai';
import { testApp, type LogEntry } from './route-helpers';

const story: Story = { shared: ['Both agree the trip was booked'], differing: [], oneSided: [], feelings: { a: ['tired'], b: ['left out'] } };

function caseFileReply(input: AiRunInput, signalForB = false): AiRunResult {
  const previous = JSON.parse(input.system.split('Current case file (JSON):\n')[1]!) as CaseFile;
  const base = previous.version === 0 ? emptyCaseFile() : previous;
  const next: CaseFile = {
    ...base, version: previous.version + 1,
    openAreas: [{ forSide: 'a', area: 'how the plan was communicated' }, { forSide: 'b', area: 'how the plan was communicated' }],
    safetySignals: signalForB && input.system.includes('side B') ? [{ side: 'b', kind: 'fear' }] : [],
  };
  return { kind: 'ok', text: JSON.stringify(next) };
}

const working = (opts: { signalForB?: boolean } = {}) => fakeAi((task, input) => {
  if (task === 'interview') return { kind: 'ok', text: 'What happened next?' };
  if (task === 'casefile') return caseFileReply(input, opts.signalForB);
  if (task === 'story') return { kind: 'ok', text: JSON.stringify(story) };
  return { kind: 'ok', text: 'Holiday planning' };
});

const as = (user: string) => ({ 'x-test-user': user });
const tokenOf = (url: string) => url.split('#t=')[1]!;

const watched: { logs: LogEntry[]; secrets: string[] }[] = [];
const track = (secrets: string[], t: { logs: LogEntry[] }): string[] => {
  const w = watched.find((x) => x.logs === t.logs) ?? (watched.push({ logs: t.logs, secrets }), watched[watched.length - 1]!);
  return w.secrets;
};

afterEach(() => {
  const all = watched.splice(0);
  for (const { logs, secrets } of all) {
    const logged = JSON.stringify(logs);
    for (const secret of secrets) expect(logged, `log leaked ${secret}`).not.toContain(secret);
  }
});

async function start(ai = working().ai, now?: () => Date) {
  const t = testApp(ai, now);
  const secrets = track([], t);
  const created = await request(t.app).post('/discussions').set(as('A')).send({ topic: 'Holiday planning secrets', locale: 'pl' });
  const id = created.body.id as string;
  const token = tokenOf(created.body.inviteUrl as string);
  secrets.push('Holiday planning secrets', token);
  return { ...t, id, token, created };
}
async function startAndJoin(ai = working().ai) {
  const s = await start(ai);
  await request(s.app).post('/invites/claim').set(as('B')).send({ token: s.token, locale: 'en' });
  return s;
}
const say = (s: { app: Parameters<typeof request>[0]; id: string; logs: LogEntry[] }, user: string, text: string) => {
  if (text.length > 8) track([], s).push(text);
  return say_(s, user, text);
};
const say_ = (s: { app: Parameters<typeof request>[0]; id: string }, user: string, text: string) =>
  request(s.app).post(`/discussions/${s.id}/messages`).set(as(user)).send({ text });

describe('between routes', () => {
  it('runs a full discussion to the reveal and a second round', async () => {
    const s = await startAndJoin();
    expect(s.created.status).toBe(201);
    for (const u of ['A', 'B']) { await say(s, u, `${u} one`); await say(s, u, `${u} two`); }
    for (const u of ['A', 'B']) expect((await request(s.app).post(`/discussions/${s.id}/closing`).set(as(u))).status).toBe(200);
    expect((await request(s.app).post(`/discussions/${s.id}/done`).set(as('A'))).body).toEqual({ bothDone: false });
    expect((await request(s.app).post(`/discussions/${s.id}/done`).set(as('B'))).body).toEqual({ bothDone: true });
    await expect.poll(async () => (await request(s.app).get(`/discussions/${s.id}`).set(as('A'))).body.rounds[0].state).toBe('revealed');
    for (const u of ['A', 'B']) {
      const view = (await request(s.app).get(`/discussions/${s.id}`).set(as(u))).body;
      expect(view.rounds[0].story.pl).toEqual(story);
      const texts = view.rounds[0].messages.map((m: { text: string }) => m.text);
      expect(texts).toEqual(expect.arrayContaining(['A one', 'B one', 'B two']));
    }
    const next = await request(s.app).post(`/discussions/${s.id}/rounds`).set(as('A'));
    expect(next.status).toBe(201);
    expect(next.body).toEqual({ n: 2 });
  });

  it('never returns the other side before the reveal', async () => {
    const s = await startAndJoin();
    await say(s, 'A', 'A-ONLY-TEXT');
    const bodies = [
      await request(s.app).get('/discussions').set(as('B')),
      await request(s.app).get(`/discussions/${s.id}`).set(as('B')),
      await say(s, 'B', 'my own words'),
      await request(s.app).post(`/discussions/${s.id}/closing`).set(as('B')),
      await request(s.app).post(`/discussions/${s.id}/done`).set(as('B')),
    ];
    for (const r of bodies) expect(JSON.stringify(r.body)).not.toContain('A-ONLY-TEXT');
  });

  it('shows the same-events share and asks a bring-closer question on request, never sending the event id', async () => {
    const told = (id: string, side: 'a' | 'b', name: string) => ({ id, name, summary: `s ${id}`, versions: [{ side, facts: `facts ${id}` }], agreement: 'one-sided' as const });
    const { ai, calls } = fakeAi((task, input) => {
      if (task === 'casefile') {
        const previous = JSON.parse(input.system.split('Current case file (JSON):\n')[1]!) as CaseFile;
        const next: CaseFile = { ...emptyCaseFile(), version: previous.version + 1, events: [told('EVT-ID-123', 'b', 'Saturday party'), told('e2', 'a', 'the call'), told('e3', 'a', 'the drive')] };
        return { kind: 'ok', text: JSON.stringify(next) };
      }
      return { kind: 'ok', text: 'What happened then?' };
    });
    const s = await startAndJoin(ai);
    await say(s, 'B', 'B told the party');
    await say(s, 'A', 'A told the call');
    const view = () => request(s.app).get(`/discussions/${s.id}`).set(as('A'));
    await expect.poll(async () => (await view()).body.closeness).toEqual({ percent: 0, canBringCloser: true });

    const asked = await request(s.app).post(`/discussions/${s.id}/messages`).set(as('A')).send({ text: 'A asks to get closer', closer: true });
    expect(asked.body.message.closer).toBe(true);
    expect(calls.filter((c) => c.task === 'interview').at(-1)!.input.system).toContain('"Saturday party"');
    const after = await view();
    expect(after.body.closeness.canBringCloser).toBe(false);
    for (const body of [asked.body, after.body]) expect(JSON.stringify(body)).not.toContain('EVT-ID-123');

    const bad = await request(s.app).post(`/discussions/${s.id}/messages`).set(as('A')).send({ text: 'x', closer: 'yes' });
    expect(bad.status).toBe(400);
  });

  it('keeps the switch on a retry after the interviewer failed', async () => {
    const told = (id: string, side: 'a' | 'b', name: string) => ({ id, name, summary: `s ${id}`, versions: [{ side, facts: `facts ${id}` }], agreement: 'one-sided' as const });
    let down = false;
    const { ai, calls } = fakeAi((task) => {
      if (task === 'casefile') {
        const next: CaseFile = { ...emptyCaseFile(), version: 1, events: [told('e1', 'b', 'Saturday party'), told('e2', 'a', 'the call'), told('e3', 'a', 'the drive')] };
        return { kind: 'ok', text: JSON.stringify(next) };
      }
      return down ? new AiError('unavailable', 'x') : { kind: 'ok', text: 'What happened then?' };
    });
    const s = await startAndJoin(ai);
    await say(s, 'B', 'B told the party');
    await say(s, 'A', 'A told the call');
    await expect.poll(async () => (await request(s.app).get(`/discussions/${s.id}`).set(as('A'))).body.closeness.canBringCloser).toBe(true);
    down = true;
    expect((await request(s.app).post(`/discussions/${s.id}/messages`).set(as('A')).send({ text: 'A wants closer', closer: true })).status).toBe(503);
    down = false;
    const retried = await request(s.app).post(`/discussions/${s.id}/retry`).set(as('A')).send({ closer: true });
    expect(retried.body.message.closer).toBe(true);
    expect(calls.filter((c) => c.task === 'interview').at(-1)!.input.system).toContain('"Saturday party"');
    expect((await request(s.app).post(`/discussions/${s.id}/retry`).set(as('A')).send({ closer: 1 })).status).toBe(400);
  });

  it('refuses own, used and unknown invites', async () => {
    const s = await start();
    const own = await request(s.app).post('/invites/claim').set(as('A')).send({ token: s.token, locale: 'pl' });
    expect([own.status, own.body.code]).toEqual([403, 'invite-own']);
    expect((await request(s.app).post('/invites/claim').set(as('B')).send({ token: s.token, locale: 'en' })).body).toEqual({ discussionId: s.id });
    const third = await request(s.app).post('/invites/claim').set(as('C')).send({ token: s.token, locale: 'en' });
    expect([third.status, third.body.code]).toEqual([409, 'invite-used']);
    const unknown = await request(s.app).post('/invites/claim').set(as('C')).send({ token: 'nope-nope-nope-nope-nope', locale: 'en' });
    expect([unknown.status, unknown.body.code]).toEqual([404, 'invite-invalid']);
  });

  it('answers a repeat claim by the person who joined with the same discussion', async () => {
    const s = await startAndJoin();
    const again = await request(s.app).post('/invites/claim').set(as('B')).send({ token: s.token, locale: 'en' });
    expect([again.status, again.body]).toEqual([200, { discussionId: s.id }]);
  });

  it('revokes the pending platform link when the discussion is closed', async () => {
    const s = await start();
    expect((await request(s.app).post(`/discussions/${s.id}/close`).set(as('A'))).status).toBe(204);
    expect(s.links.get('link1')?.revoked).toBe(true);
  });

  it('checks side a before it creates a new platform link', async () => {
    const s = await startAndJoin();
    expect((await request(s.app).post(`/discussions/${s.id}/invite`).set(as('B'))).status).toBe(404);
    expect([...s.links.keys()]).toEqual(['link1']);
  });

  it('revokes the platform link when the invite is claimed', async () => {
    const s = await startAndJoin();
    expect(s.links.get('link1')?.revoked).toBe(true);
  });

  it('answers 410 for an expired invite', async () => {
    let clock = new Date('2026-12-05T10:00:00Z');
    const s = await start(working().ai, () => clock);
    clock = new Date('2026-12-13T10:00:00Z');
    const r = await request(s.app).post('/invites/claim').set(as('B')).send({ token: s.token, locale: 'en' });
    expect([r.status, r.body.code]).toEqual([410, 'invite-expired']);
  });

  it('gives admins counts only and refuses members', async () => {
    const s = await startAndJoin();
    await say(s, 'A', 'A-ONLY-TEXT');
    const admin = await request(s.app).get('/admin/stats').set({ ...as('root'), 'x-test-role': 'admin' });
    expect(admin.status).toBe(200);
    expect(admin.body).toEqual({
      discussions: { waiting: 0, active: 1, closed: 0 },
      rounds: { active: 1, revealing: 0, revealed: 0, blocked: 0 },
      storyFailures: 0, aiTurnsToday: 1,
    });
    expect(JSON.stringify(admin.body)).not.toMatch(/Holiday|A-ONLY-TEXT/);
    expect((await request(s.app).get('/admin/stats').set(as('A'))).status).toBe(403);
  });

  it('keeps the answer when the AI fails, then retries once', async () => {
    let failing = true;
    const { ai } = fakeAi((task, input) => {
      if (task === 'interview') return failing ? new AiError('unavailable', 'down') : { kind: 'ok', text: 'What happened next?' };
      if (task === 'casefile') return caseFileReply(input);
      return { kind: 'ok', text: 'x' };
    });
    const s = await startAndJoin(ai);
    const failed = await say(s, 'A', 'my answer');
    expect([failed.status, failed.body.code]).toEqual([503, 'ai-unavailable']);
    expect(failed.body.message).toBe('The interviewer is unavailable right now. Your answer is saved; press Try again.');
    const saved = (await request(s.app).get(`/discussions/${s.id}`).set(as('A'))).body.rounds[0].messages;
    expect(saved.map((m: { text: string }) => m.text)).toEqual(['my answer']);
    failing = false;
    const retried = await request(s.app).post(`/discussions/${s.id}/retry`).set(as('A'));
    expect(retried.status).toBe(200);
    expect(retried.body).toMatchObject({ kind: 'question', message: { text: 'What happened next?' } });
    const again = await request(s.app).post(`/discussions/${s.id}/retry`).set(as('A'));
    expect([again.status, again.body.code]).toEqual([409, 'nothing-to-retry']);
  });

  it('folds the answer into the case file when it is saved, even if the interviewer fails, and a retry adds no second update', async () => {
    let failing = true;
    const { ai, calls } = fakeAi((task, input) => {
      if (task === 'interview') return failing ? new AiError('unavailable', 'down') : { kind: 'ok', text: 'What happened next?' };
      if (task === 'casefile') return caseFileReply(input);
      return { kind: 'ok', text: 'x' };
    });
    const s = await startAndJoin(ai);
    expect((await say(s, 'A', 'FOLDED-ANSWER')).status).toBe(503);
    await expect.poll(() => calls.filter((c) => c.task === 'casefile').length).toBe(1);
    expect(calls.find((c) => c.task === 'casefile')!.input.messages[0]!.content).toContain('FOLDED-ANSWER');
    failing = false;
    expect((await request(s.app).post(`/discussions/${s.id}/retry`).set(as('A'))).status).toBe(200);
    await new Promise((r) => setTimeout(r, 50));
    expect(calls.filter((c) => c.task === 'casefile')).toHaveLength(1);
  });

  it('refuses "done" with 409 in-progress while a turn is still running', async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    const { ai } = working();
    let hold = false;
    const gated: typeof ai = { run: async (task, input) => { if (task === 'interview' && hold) await gate; return ai.run(task, input); } };
    const s = await startAndJoin(gated);
    await say(s, 'A', 'answered before');
    await request(s.app).post(`/discussions/${s.id}/closing`).set(as('A'));
    hold = true;
    const first = say(s, 'A', 'closing answer here').then((r) => r);
    await expect.poll(() => s.db.prepare("SELECT count(*) FROM message WHERE role = 'user'").pluck().get()).toBe(2);
    const done = await request(s.app).post(`/discussions/${s.id}/done`).set(as('A'));
    expect([done.status, done.body.code]).toEqual([409, 'in-progress']);
    release();
    expect((await first).status).toBe(200);
    expect((await request(s.app).post(`/discussions/${s.id}/done`).set(as('A'))).status).toBe(200);
  });

  it('maps the user quota to 429 with the exact message', async () => {
    const { ai } = fakeAi((task) => (task === 'interview' ? new AiError('user-quota', 'quota') : { kind: 'ok', text: 'x' }));
    const s = await startAndJoin(ai);
    const r = await say(s, 'A', 'hello');
    expect([r.status, r.body.code]).toEqual([429, 'ai-user-quota']);
    expect(r.body.message).toBe("You have reached today's limit. You can continue tomorrow.");
  });

  it('validates bodies and names the field and limit', async () => {
    const s = await startAndJoin();
    const empty = await say(s, 'A', '');
    expect([empty.status, empty.body.code]).toEqual([400, 'invalid']);
    const long = await say(s, 'A', 'x'.repeat(4001));
    expect([long.status, long.body.code]).toEqual([400, 'invalid']);
    expect(long.body.message).toContain('text');
    expect(long.body.message).toContain('4000');
    const topic = await request(s.app).post('/discussions').set(as('A')).send({ topic: 't'.repeat(201), locale: 'pl' });
    expect([topic.status, topic.body.code]).toEqual([400, 'invalid']);
    expect(topic.body.message).toContain('200');
    expect((await request(s.app).post('/invites/claim').set(as('C')).send({ locale: 'pl' })).status).toBe(400);
  });

  it('blocks the discussion on a safety signal and tells each side only what it may know', async () => {
    const s = await startAndJoin(working({ signalForB: true }).ai);
    await say(s, 'B', 'something frightening');
    await expect.poll(async () => (await request(s.app).get(`/discussions/${s.id}`).set(as('B'))).body.blocked).toBe(true);
    const b = (await request(s.app).get(`/discussions/${s.id}`).set(as('B'))).body;
    const a = (await request(s.app).get(`/discussions/${s.id}`).set(as('A'))).body;
    expect([b.blocked, b.disclosedBySelf]).toEqual([true, true]);
    expect([a.blocked, a.disclosedBySelf]).toEqual([true, false]);
    expect(JSON.stringify(a)).not.toMatch(/fear|frightening/);
    expect((await request(s.app).post(`/discussions/${s.id}/done`).set(as('A'))).status).toBe(409);
    expect((await request(s.app).post(`/discussions/${s.id}/rounds`).set(as('A'))).status).toBe(409);
  });

  it('serves the invite with no-store, only to side a, and replaces it', async () => {
    const s = await start();
    const got = await request(s.app).get(`/discussions/${s.id}/invite`).set(as('A'));
    expect(got.headers['cache-control']).toBe('no-store');
    expect(got.body).toEqual({ url: expect.stringContaining('#t=tok1') });
    const fresh = await request(s.app).post(`/discussions/${s.id}/invite`).set(as('A'));
    expect(fresh.body.url).toContain('#t=tok2');
    expect(s.links.get('link1')?.revoked).toBe(true);
    await request(s.app).post('/invites/claim').set(as('B')).send({ token: tokenOf(fresh.body.url as string), locale: 'en' });
    expect((await request(s.app).get(`/discussions/${s.id}/invite`).set(as('B'))).status).toBe(404);
    expect((await request(s.app).post(`/discussions/${s.id}/invite`).set(as('B'))).status).toBe(404);
  });

  it('suggests a topic and passes crisis through', async () => {
    const ok = await request(testApp(working().ai).app).post('/topic-suggestion').set(as('A')).send({ topic: 'she ruined everything', locale: 'en' });
    expect(ok.body).toEqual({ suggestion: 'Holiday planning' });
    const crisis = await request(testApp(fakeAi(() => ({ kind: 'crisis' as const, text: '' })).ai).app)
      .post('/topic-suggestion').set(as('A')).send({ topic: 'x'.repeat(5), locale: 'en' });
    expect(crisis.body).toEqual({ crisis: true });
  });

  it('closes, undoes done, and refuses writes afterwards', async () => {
    const s = await startAndJoin();
    await say(s, 'A', 'one');
    await request(s.app).post(`/discussions/${s.id}/closing`).set(as('A'));
    await request(s.app).post(`/discussions/${s.id}/done`).set(as('A'));
    expect((await request(s.app).delete(`/discussions/${s.id}/done`).set(as('A'))).status).toBe(204);
    expect((await request(s.app).post(`/discussions/${s.id}/close`).set(as('A'))).status).toBe(204);
    const r = await say(s, 'A', 'two');
    expect([r.status, r.body.code]).toEqual([409, 'closed']);
  });

  it('never logs message text, the topic or a token', async () => {
    const s = await startAndJoin(fakeAi((task, input) => {
      if (task === 'interview') return new AiError('unavailable', 'LOG-LEAK-CANARY');
      if (task === 'casefile') return caseFileReply(input);
      return { kind: 'ok', text: 'x' };
    }).ai);
    await say(s, 'A', 'PRIVATE-WORDS');
    await request(s.app).post('/invites/claim').set(as('C')).send({ token: 'bogus-bogus-bogus-bogus', locale: 'en' });
    await request(s.app).get(`/discussions/${s.id}`).set(as('A'));
    const logged = JSON.stringify(s.logs);
    for (const secret of ['PRIVATE-WORDS', 'LOG-LEAK-CANARY', 'Holiday planning secrets', s.token, 'bogus-bogus']) expect(logged).not.toContain(secret);
  });

  it('joins a retry to the interview already in flight', async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    const { ai, calls } = fakeAi(() => ({ kind: 'ok', text: 'What happened next?' }));
    const gated: typeof ai = { run: async (task, input) => { if (task === 'interview') await gate; return ai.run(task, input); } };
    const s = await startAndJoin(gated);
    const original = say(s, 'A', 'first answer here').then((r) => r);
    await expect.poll(() => calls.length + (s.db.prepare("SELECT count(*) FROM message WHERE role = 'user'").pluck().get() as number)).toBeGreaterThan(0);
    const retry = request(s.app).post(`/discussions/${s.id}/retry`).set(as('A')).then((r) => r);
    await new Promise((r) => setTimeout(r, 50));
    release();
    const [first, second] = await Promise.all([original, retry]);
    expect([first.status, second.status]).toEqual([200, 200]);
    expect(second.body.message.id).toBe(first.body.message.id);
    await expect.poll(() => calls.filter((c) => c.task === 'casefile').length).toBe(1);
    await new Promise((r) => setTimeout(r, 50));
    expect(calls.filter((c) => c.task === 'casefile')).toHaveLength(1);
    expect(calls.filter((c) => c.task === 'interview')).toHaveLength(1);
    expect(s.db.prepare("SELECT count(*) FROM message WHERE role = 'assistant'").pluck().get()).toBe(1);
  });

  it('refuses a second answer while the interviewer is still replying', async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    const { ai, calls } = fakeAi(() => ({ kind: 'ok', text: 'What happened next?' }));
    const gated: typeof ai = { run: async (task, input) => { if (task === 'interview') await gate; return ai.run(task, input); } };
    const s = await startAndJoin(gated);
    const first = say(s, 'A', 'first answer here').then((r) => r);
    await expect.poll(() => s.db.prepare("SELECT count(*) FROM message WHERE role = 'user'").pluck().get()).toBe(1);
    const second = await say(s, 'A', 'second answer here');
    expect([second.status, second.body.code]).toEqual([409, 'in-progress']);
    release();
    expect((await first).status).toBe(200);
    expect(s.db.prepare("SELECT count(*) FROM message WHERE role = 'user'").pluck().get()).toBe(1);
    expect(calls.filter((c) => c.task === 'interview')).toHaveLength(1);
  });
});
