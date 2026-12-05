// Usage: node scripts/check-health.mjs '<body of GET /api/health>'
// Exits 1 unless the host answered { ok: true, apps: { <slug>: 'ok', ... } } with every app ok.
const HINT = 'Check pm2 logs cortex for the cause; the new code is already live.';

function fail(message) {
  console.error(`[deploy] ${message}. ${HINT}`);
  process.exit(1);
}

let body;
try {
  body = JSON.parse(process.argv[2] ?? '');
} catch {
  fail('health check did not return JSON');
}
if (typeof body !== 'object' || body === null || body.ok !== true || typeof body.apps !== 'object' || body.apps === null) {
  fail('health check returned an unexpected body');
}
const broken = Object.entries(body.apps).filter(([, status]) => status !== 'ok');
for (const [slug, status] of broken) console.error(`[deploy] app ${slug} is ${String(status)}`);
if (broken.length > 0) fail(`${broken.length} app(s) not ok`);
