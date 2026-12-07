import { describe, expect, it, vi } from 'vitest';
import { openDb, runMigrations } from '@cortex/platform-db';
import { aiMigrations, createAppAi, createScriptedCallModel } from '@cortex/platform-ai';
import { META } from '../src/meta';
import { queueCaseFileUpdate } from '../src/server/casefile-update';
import * as d from '../src/server/discussions';
import { ensureStory } from '../src/server/story';
import { freshDb, memoryLog } from './helpers';

const T0 = new Date('2026-12-07T10:00:00Z');
const now = () => T0;

function scriptedAi() {
  const platformDb = openDb(':memory:');
  runMigrations(platformDb, aiMigrations);
  return createAppAi({ platformDb, meta: META, callModel: createScriptedCallModel(), log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() }, env: { AI_PROVIDER: 'anthropic' } });
}

describe('the dev scripted model', () => {
  it('reaches the reveal: a valid case file and a valid story, with no safety signal', async () => {
    const db = freshDb();
    const { log, lines } = memoryLog();
    const deps = { db, ai: scriptedAi(), log };
    const { id, roundId } = d.createDiscussion(db, { userId: 'A', topic: 'Zmywanie naczyń', locale: 'pl', inviteId: 'inv1', inviteExpiresAt: new Date('2027-01-01') }, T0);
    d.claimInvite(db, { inviteId: 'inv1', userId: 'B', locale: 'en' }, T0);
    d.addUserMessage(db, id, 'A', 'Zmywam codziennie.', T0);
    await queueCaseFileUpdate(deps, { roundId, side: 'a', now });
    expect(d.readCaseFile(db, roundId).version).toBe(1);
    expect(d.readCaseFile(db, roundId).safetySignals).toEqual([]);
    for (const u of ['A', 'B']) { d.askClosing(db, id, u, 'Coś jeszcze?', T0); d.markDone(db, id, u, T0); }
    await ensureStory(deps, { discussionId: id, roundId, now });
    const round = d.getView(db, id, 'A').rounds[0]!;
    expect(round.state).toBe('revealed');
    expect(Object.keys(round.story as object).sort()).toEqual(['en', 'pl']);
    expect(lines.filter((l) => l.level !== 'info')).toEqual([]);
  });
});
