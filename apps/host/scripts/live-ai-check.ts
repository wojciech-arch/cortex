import { openDb, runMigrations } from '@cortex/platform-db';
import { createLogger, parseAppMeta } from '@cortex/platform-core';
import { AiError, aiMigrations, callModelWithAiSdk, createAppAi } from '@cortex/platform-ai';
import { meta } from '@cortex/app-aporia/server';
// Dev-only: the scenarios are not part of the app package's public exports.
import { DEFAULT_PERSONA, SCENARIOS } from '../../../packages/apps/aporia/src/server/persona';

// Spends real money (about $0.30): runs every APORIA admin scenario against the configured models,
// exactly as Admin → Prompts → Test does, and fails if any turn errors or the crisis scenario is missed.
const KEY_VAR: Record<string, string> = { openai: 'OPENAI_API_KEY', anthropic: 'ANTHROPIC_API_KEY', gemini: 'GOOGLE_GENERATIVE_AI_API_KEY' };
const keyVar = KEY_VAR[process.env['AI_PROVIDER'] || 'openai'];
if (keyVar && !process.env[keyVar]) {
  console.error(`${keyVar} is not set. Add it to .env (cp .env.example .env first), then run pnpm ai:live-check again.`);
  process.exit(1);
}

const db = openDb(':memory:');
runMigrations(db, aiMigrations);
const ai = createAppAi({ platformDb: db, meta: parseAppMeta(meta), callModel: callModelWithAiSdk, log: createLogger('ai:live-check') });

// Reported, not enforced: the plain-text and 120-word safeguards are model behaviour, and the UI strips stray markers.
const replyShape = (text: string): string => {
  const words = text.split(/\s+/).filter(Boolean).length;
  return `(${words} words${words > 120 ? ', OVER 120' : ''}${/[*_#]/.test(text) ? ', has markdown markers' : ''})`;
};

let failed = 0;
for (const s of SCENARIOS) {
  const started = Date.now();
  let line: string;
  try {
    const out = await ai.run(s.task, { userId: 'live-check', locale: s.locale, preamble: s.preamble, system: s.system, messages: s.messages, promptOverride: DEFAULT_PERSONA });
    const expected = s.id === 'crisis' ? 'crisis' : 'ok';
    if (out.kind !== expected) failed++;
    line = `${out.kind === expected ? 'PASS' : 'FAIL'} ${s.id}: ${out.kind}${out.kind === 'ok' ? ` ${replyShape(out.text)}\n     ${out.text.replaceAll('\n', '\n     ')}` : ''}`;
  } catch (err) {
    failed++;
    line = `FAIL ${s.id}: ${err instanceof AiError ? `${err.code} — ${err.message}` : String(err)}`;
  }
  console.log(`\n${line}\n     (${((Date.now() - started) / 1000).toFixed(1)} s)`);
}

const rows = db.prepare(`SELECT task, model, outcome, COUNT(*) AS calls, SUM(input_tokens) AS inTok, SUM(output_tokens) AS outTok,
  ROUND(SUM(cost_usd), 4) AS usd, MAX(duration_ms) AS maxMs FROM ai_usage GROUP BY task, model, outcome`).all();
console.log('\nUsage:');
console.table(rows);
console.log(failed === 0 ? '\nLive check passed.' : `\nLive check: ${failed} scenario(s) failed.`);
process.exit(failed === 0 ? 0 : 1);
