import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium, type APIRequestContext, type APIResponse, type Browser, type BrowserContext, type Page } from 'playwright';
import { screens, type Screen, type ScreenRole } from './list';

const ROOT = join(import.meta.dirname, '..', '..');
const VIEWPORTS = [{ name: '375x812', width: 375, height: 812 }, { name: '1280x800', width: 1280, height: 800 }] as const;
type Mode = 'light' | 'dark';

const secret = () => randomBytes(36).toString('base64url');
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function fail(message: string): never {
  throw new Error(`screens: ${message}`);
}

function field(value: unknown, key: string): unknown {
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>)[key] : undefined;
}
function text(value: unknown, key: string): string {
  const v = field(value, key);
  return typeof v === 'string' ? v : fail(`expected a string "${key}" in an API response; the API shape changed, update scripts/screens/run.ts.`);
}
function list(value: unknown, key: string): unknown[] {
  const v = field(value, key);
  return Array.isArray(v) ? v : fail(`expected a list "${key}" in an API response; the API shape changed, update scripts/screens/run.ts.`);
}

async function ok(res: APIResponse, what: string): Promise<unknown> {
  if (!res.ok()) fail(`${what} failed with HTTP ${res.status()}: ${(await res.text()).slice(0, 300)}`);
  return res.status() === 204 ? null : res.json();
}

async function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const s = createServer();
    s.once('error', reject);
    s.listen(0, '127.0.0.1', () => {
      const addr = s.address();
      s.close(() => (typeof addr === 'object' && addr ? resolve(addr.port) : reject(new Error('screens: no free port'))));
    });
  });
}

function runCommand(cmd: string, args: string[], opts: { input?: string; env?: NodeJS.ProcessEnv } = {}): void {
  const r = spawnSync(cmd, args, { cwd: ROOT, input: opts.input, env: opts.env ?? process.env, encoding: 'utf8', stdio: opts.input === undefined ? ['ignore', 'inherit', 'inherit'] : ['pipe', 'inherit', 'inherit'] });
  if (r.status !== 0) fail(`"${cmd} ${args[0] ?? ''}" exited with ${r.status}. See the output above.`);
}

interface Host { base: string; stop: () => void }

async function startHost(env: NodeJS.ProcessEnv, base: string): Promise<Host> {
  const log: string[] = [];
  const child: ChildProcess = spawn('node', ['apps/host/dist/main.js'], { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'] });
  const keep = (b: Buffer) => { log.push(b.toString()); if (log.length > 50) log.shift(); };
  child.stdout?.on('data', keep);
  child.stderr?.on('data', keep);
  let exited = false;
  child.once('exit', () => { exited = true; });
  const stop = () => { if (!exited) child.kill('SIGTERM'); };
  for (let i = 0; i < 100; i++) {
    if (exited) fail(`the host exited early:\n${log.join('')}`);
    try {
      if ((await fetch(`${base}/api/a/aporia/manifest`)).ok) return { base, stop };
    } catch { /* not listening yet */ }
    await sleep(200);
  }
  stop();
  return fail(`the host did not come up in 20 s:\n${log.join('')}`);
}

type StorageState = Awaited<ReturnType<APIRequestContext['storageState']>>;

interface Seeded {
  sessions: Record<'fresh' | 'revealed' | 'dialog' | 'closed' | 'closedArchived' | 'spreadDown' | 'spreadOne' | 'closedAtlas', string>;
  /** Clicking Wgląd Atlasu saves the reading for good, so every shot that clicks it needs a session of its own. */
  newAtlasSession: () => Promise<string>;
  /** Polish name of the card that gets an English translation. */
  cardToTranslate: string;
  states: Record<Exclude<ScreenRole, 'signed-out'>, StorageState>;
  newJoinToken: () => Promise<string>;
}

async function signIn(api: APIRequestContext, email: string, password: string): Promise<void> {
  await ok(await api.post('/api/auth/sign-in/email', { data: { email, password } }), `sign-in of ${email}`);
}

async function seed(base: string, passwords: { superadmin: string; appAdmin: string; namedMember: string }): Promise<{ seeded: Seeded; close: () => Promise<void> }> {
  const { request } = await import('playwright');
  const contexts: APIRequestContext[] = [];
  const newApi = async () => {
    const c = await request.newContext({ baseURL: base, extraHTTPHeaders: { origin: base } });
    contexts.push(c);
    return c;
  };
  const sup = await newApi();
  await signIn(sup, 'screens-superadmin@example.com', passwords.superadmin);

  await ok(await sup.post('/api/admin/apps/aporia/accounts', { data: { email: 'screens-admin@example.com', name: 'Zofia Adminka', password: passwords.appAdmin, role: 'admin' } }), 'creating the app admin');
  await ok(await sup.post('/api/admin/apps/aporia/accounts', { data: { email: 'screens-member@example.com', name: 'Marek Członek', password: passwords.namedMember, role: 'member' } }), 'creating a named member');
  const admin = await newApi();
  await signIn(admin, 'screens-admin@example.com', passwords.appAdmin);
  const named = await newApi();
  await signIn(named, 'screens-member@example.com', passwords.namedMember);

  const A = '/api/a/aporia/admin';
  await ok(await admin.put(`${A}/settings`, { data: { sessionsPerDay: 20 } }), 'raising the session limit');
  const spreads = list(await ok(await admin.get(`${A}/spreads`), 'listing spreads'), 'spreads');
  const bySlug = (slug: string) => {
    const s = spreads.find((x) => field(x, 'slug') === slug);
    return s ? Number(field(s, 'id')) : fail(`seeded spread "${slug}" not found`);
  };
  await ok(await admin.post(`${A}/spreads/${bySlug('slepy-punkt')}/status`, { data: { status: 'published' } }), 'publishing a three-card spread');
  await ok(await admin.post(`${A}/spreads/${bySlug('anatomia-decyzji')}/status`, { data: { status: 'archived' } }), 'archiving a spread');
  const draft = await ok(await admin.post(`${A}/spreads`, { data: {
    name: 'Szkic: trzy kroki', purpose: 'Rozkład w przygotowaniu.',
    positions: [{ label: 'Początek', meaning: 'Skąd wychodzisz.' }, { label: 'Środek', meaning: 'Co się dzieje teraz.' }, { label: 'Koniec', meaning: 'Dokąd to zmierza.' }, { label: 'Zbędny', meaning: 'Ta pozycja zostanie zarchiwizowana.' }],
  } }), 'creating a draft spread');
  await ok(await admin.post(`${A}/spreads/${Number(field(draft, 'id'))}/slots/3/status`, { data: { status: 'archived' } }), 'archiving a spread position');
  await ok(await admin.post(`${A}/rules/principle-7/status`, { data: { status: 'archived' } }), 'archiving a rule');

  const cards = list(await ok(await admin.get(`${A}/cards`), 'listing cards'), 'cards');
  const withSymbol = cards.find((c) => typeof field(c, 'imagePath') === 'string') ?? fail('no seeded card has a symbol; the symbol editor screens need one');
  const cardId = text(withSymbol, 'id');
  const cardToTranslate = text(field(field(withSymbol, 'texts'), 'pl'), 'name');
  await ok(await admin.put(`${A}/cards/${cardId}/texts/en`, { data: { name: 'The Threshold', subtitle: 'Before the step', question: 'What are you about to leave?' } }), 'translating a card');

  const newJoinToken = async (): Promise<string> => {
    const created = await ok(await sup.post('/api/admin/apps/aporia/share-links', { data: { label: `screens ${secret().slice(0, 6)}`, maxUses: 1, expiresAt: null } }), 'creating a share link');
    const token = new URLSearchParams(new URL(text(created, 'url')).hash.slice(1)).get('t');
    return token ?? fail('the share link has no token fragment');
  };

  const member = await newApi();
  await ok(await member.post('/api/auth/phrase/join', { data: { token: await newJoinToken(), locale: 'pl' } }), 'joining through a share link');

  const M = '/api/a/aporia';
  const create = async (situation: string) => text(await ok(await member.post(`${M}/sessions`, { data: { situation, spreadSlug: 'slepy-punkt', locale: 'pl' } }), 'creating a session'), 'id');
  const revealOne = async (id: string, positionIdx: number) => {
    await ok(await member.post(`${M}/sessions/${id}/cards/${positionIdx}/reveal`), 'revealing a card');
  };
  const askAtlas = async (id: string, positionIdx: number) => {
    await ok(await member.post(`${M}/sessions/${id}/cards/${positionIdx}/atlas-insight`), 'asking for a Wgląd Atlasu');
  };
  const firstPosition = async (id: string) => Number(field(list(await detail(id), 'cards')[0], 'positionIdx'));
  const detail = async (id: string) => ok(await member.get(`${M}/sessions/${id}`), 'reading a session');
  const revealAll = async (id: string) => {
    for (const c of list(await detail(id), 'cards')) await ok(await member.post(`${M}/sessions/${id}/cards/${Number(field(c, 'positionIdx'))}/reveal`), 'revealing a card');
  };
  const talk = async (id: string, turns: string[]) => {
    await ok(await member.post(`${M}/sessions/${id}/dialog`, { data: { mode: 'self' } }), 'opening the dialog');
    for (const t of turns) await ok(await member.post(`${M}/sessions/${id}/dialog`, { data: { mode: 'self', text: t } }), 'answering in the dialog');
  };
  const finish = async (id: string, insight: string) => {
    await ok(await member.patch(`${M}/sessions/${id}/cards/${Number(field(list(await detail(id), 'cards')[0], 'positionIdx'))}`, { data: { insight } }), 'saving an insight');
    await ok(await member.post(`${M}/sessions/${id}/close`), 'closing a session');
  };

  const closed = await create('Od miesięcy odkładam rozmowę z szefem o zmianie zakresu obowiązków.');
  await revealAll(closed);
  await talk(closed, ['Trochę pasuje, najbardziej obawa przed odmową.']);
  await finish(closed, 'Boję się usłyszeć nie.');

  const closedArchived = await create('Zastanawiam się, czy wracać do projektu, który porzuciłem rok temu.');
  await revealAll(closedArchived);
  await finish(closedArchived, 'Chcę wrócić, ale na nowych zasadach.');
  const drawn = text(field(list(await detail(closedArchived), 'cards')[0], 'card'), 'id');

  const dialog = await create('Nie wiem, jak podzielić czas między pracę a naukę do egzaminu.');
  await revealAll(dialog);
  await talk(dialog, ['Chyba nie umiem odmawiać.', 'Może to kwestia priorytetów.']);

  const revealed = await create('Mam wrażenie, że w zespole nikt nie słyszy moich propozycji.');
  await revealAll(revealed);

  const closedAtlas = await create('Wahałam się, czy zmienić zawód po dziesięciu latach w jednej firmie.');
  await revealAll(closedAtlas);
  await askAtlas(closedAtlas, await firstPosition(closedAtlas));
  await finish(closedAtlas, 'Szukam zgody na zmianę, a nie gwarancji.');

  const spreadDown = await create('Nie wiem, czy powiedzieć rodzicom o decyzji o wyprowadzce.');
  const spreadOne = await create('Zastanawiam się, czy przyjąć rolę kierowniczki zespołu.');
  await revealOne(spreadOne, await firstPosition(spreadOne));

  const newAtlasSession = async () => {
    const id = await create('Chcę zrozumieć, dlaczego ciągle odkładam rozmowę o pieniądzach.');
    await revealAll(id);
    return id;
  };

  const fresh = await create('Muszę zdecydować, czy przyjąć ofertę przeprowadzki do innego miasta.');

  await ok(await admin.post(`${A}/cards/${drawn}/status`, { data: { status: 'retired' } }), 'archiving a card');

  return {
    seeded: { sessions: { fresh, revealed, dialog, closed, closedArchived, spreadDown, spreadOne, closedAtlas }, newAtlasSession, cardToTranslate, newJoinToken, states: {
      member: await member.storageState(), 'named-member': await named.storageState(), 'app-admin': await admin.storageState(), superadmin: await sup.storageState(),
    } },
    close: async () => { await Promise.all(contexts.map((c) => c.dispose())); },
  };
}

const TRANSLATION_LABEL = 'Tłumaczenie';
const ARCHIVED_LABEL = 'Zarchiwizowane';
const RESTORE_LABEL = 'Przywróć';
const ATLAS_LABEL = 'Wgląd Atlasu';
const ATLAS_READING_START = 'Ta karta w tej pozycji może wskazywać';

const SESSION_SETUP: Record<string, keyof Seeded['sessions']> = {
  'session-fresh': 'fresh', 'session-revealed': 'revealed', 'session-dialog': 'dialog', 'session-closed': 'closed', 'session-closed-archived': 'closedArchived',
  'session-spread-down': 'spreadDown', 'session-spread-one': 'spreadOne', 'session-closed-atlas': 'closedAtlas',
};

function modesFor(s: Screen): Mode[] {
  return s.route.startsWith('/aporia') ? ['light', 'dark'] : ['light'];
}

async function settle(page: Page): Promise<void> {
  await page.waitForLoadState('networkidle');
  await page.waitForFunction(() => document.querySelector('[aria-busy="true"]') === null, undefined, { timeout: 10_000 });
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await sleep(250);
}

async function prepare(page: Page, s: Screen, cardName: string): Promise<void> {
  if (s.setup === 'start-filled') {
    await page.locator('#situation').fill('Od kilku tygodni wracam myślami do rozmowy, której nie dokończyłem.');
    await page.getByRole('radio').first().check({ force: true });
  } else if (s.setup === 'expand-archived') {
    // The sections render only after the admin data loads, so wait for them before opening every one.
    const sections = page.locator('details', { has: page.locator('summary', { hasText: ARCHIVED_LABEL }) });
    await sections.first().waitFor();
    for (const d of await sections.all()) await d.evaluate((el) => { (el as HTMLDetailsElement).open = true; });
    await page.getByRole('button', { name: RESTORE_LABEL }).first().waitFor();
  } else if (s.setup === 'open-menu') {
    await page.locator('header button[aria-expanded="false"]').last().click();
    await page.getByRole('group', { name: 'Język' }).waitFor();
  } else if (s.setup === 'card-editor') {
    await page.getByRole('button', { name: cardName, exact: true }).click();
    await page.getByRole('group', { name: 'Symbol' }).first().waitFor();
  } else if (s.setup === 'atlas-click') {
    await page.getByRole('button', { name: ATLAS_LABEL }).first().click();
    await page.getByText(ATLAS_READING_START).and(page.locator(':visible')).first().waitFor();
  } else if (s.setup === 'card-translation') {
    await page.getByRole('button', { name: cardName, exact: true }).click();
    await page.getByRole('combobox', { name: TRANSLATION_LABEL }).selectOption('en');
  }
  await settle(page);
}

async function routeFor(s: Screen, seeded: Seeded): Promise<string> {
  if (s.setup === 'atlas-click') return s.route.replace(':id', await seeded.newAtlasSession());
  const key = s.setup ? SESSION_SETUP[s.setup] : undefined;
  return key ? s.route.replace(':id', seeded.sessions[key]) : s.route;
}

const JOIN_ATTEMPTS = 3;
const LAUNCH = { args: ['--disable-gpu'] };
// Headless Chromium has died after roughly 35 pages in this setup, so the shared browser is replaced well before that.
const RECYCLE_AFTER = 10;

interface Captured { rows: string[]; overflows: string[] }

async function capture(base: string, seeded: Seeded, outDir: string): Promise<Captured> {
  let shared = await chromium.launch(LAUNCH);
  let shots = 0;
  const rows: string[] = [];
  const warnings: string[] = [];
  const overflows: string[] = [];
  const contexts = new Map<string, BrowserContext>();
  const newContext = async (browser: Browser, role: ScreenRole, vp: (typeof VIEWPORTS)[number], mode: Mode): Promise<BrowserContext> => {
    const ctx = await browser.newContext({
      viewport: { width: vp.width, height: vp.height }, colorScheme: mode === 'dark' ? 'dark' : 'light', locale: 'pl-PL',
      ...(role === 'signed-out' ? {} : { storageState: seeded.states[role] }),
    });
    await ctx.addInitScript(([theme]) => {
      try {
        localStorage.setItem('cortex.theme', theme ?? 'light');
        localStorage.setItem('cortex.locale', 'pl');
      } catch { /* opaque origins such as about:blank refuse storage */ }
    }, [mode]);
    return ctx;
  };

  async function shoot(s: Screen, vp: (typeof VIEWPORTS)[number], mode: Mode, ctx: BrowserContext): Promise<void> {
    const page = await ctx.newPage();
    page.on('pageerror', (e) => warnings.push(`${s.id} ${vp.name} ${mode}: uncaught error: ${e.message}`));
    const hash = s.setup === 'welcome-token' ? `#t=${await seeded.newJoinToken()}` : '';
    await page.goto(`${base}${await routeFor(s, seeded)}${hash}`);
    await prepare(page, s, seeded.cardToTranslate);
    const overflowPx = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    if (overflowPx > 1 && vp.width === 375) overflows.push(`${s.id} (${mode}): ${overflowPx} px of horizontal overflow at 375 px`);
    const file = `${s.id}-${vp.name}-${mode}.png`;
    await page.screenshot({ path: join(outDir, file), fullPage: true });
    rows.push(`| ${s.id} | \`${s.route}\` | ${s.role} | ${s.state} | ${mode} | ${vp.name} | [${file}](${file}) |`);
    await page.close();
  }

  const only = process.env['SCREENS_ONLY'];
  const wanted = screens.filter((x) => !only || x.id.includes(only));
  // The join page takes its headless Chromium down, so it runs last, each shot in a browser of its own.
  const ordered = [...wanted.filter((s) => s.setup !== 'welcome-token'), ...wanted.filter((s) => s.setup === 'welcome-token')];
  for (const s of ordered) {
    for (const vp of VIEWPORTS) {
      for (const mode of modesFor(s)) {
        const label = `${s.id} (${vp.name}, ${mode})`;
        if (s.setup === 'welcome-token') {
          for (let attempt = 1; ; attempt++) {
            const own = await chromium.launch(LAUNCH);
            try {
              await shoot(s, vp, mode, await newContext(own, s.role, vp, mode));
              break;
            } catch (e) {
              if (attempt === JOIN_ATTEMPTS) fail(`${label} failed ${JOIN_ATTEMPTS} times: ${e instanceof Error ? e.message : String(e)}`);
            } finally {
              await own.close().catch(() => undefined);
            }
          }
          continue;
        }
        if (shots >= RECYCLE_AFTER) {
          for (const c of contexts.values()) await c.close();
          contexts.clear();
          await shared.close();
          shared = await chromium.launch(LAUNCH);
          shots = 0;
        }
        shots++;
        const key = `${s.role}|${vp.name}|${mode}`;
        const ctx = contexts.get(key) ?? await newContext(shared, s.role, vp, mode);
        contexts.set(key, ctx);
        try {
          await shoot(s, vp, mode, ctx);
        } catch (e) {
          fail(`${label} could not be captured: ${e instanceof Error ? e.message : String(e)}`);
        }
        if (process.env['SCREENS_DEBUG']) console.log(`screens: ${label}`);
      }
    }
  }
  for (const ctx of contexts.values()) await ctx.close();
  await shared.close();
  warnings.forEach((w) => console.warn(`screens: warning: ${w}`));
  return { rows, overflows };
}

async function main(): Promise<void> {
  if (process.env['SCREENS_SKIP_BUILD'] !== '1') runCommand('pnpm', ['build']);

  const dataDir = mkdtempSync(join(tmpdir(), 'cortex-screens-'));
  const port = await freePort();
  const base = `http://127.0.0.1:${port}`;
  const passwords = { superadmin: secret(), appAdmin: secret(), namedMember: secret() };
  const env: NodeJS.ProcessEnv = {
    ...process.env, NODE_ENV: 'development', PORT: String(port), HOST: '127.0.0.1', CORTEX_BASE_URL: base, DATA_DIR: dataDir,
    BETTER_AUTH_SECRET: secret(), PHRASE_PEPPER: secret(), CORTEX_AI_FAKE: '1',
  };
  let host: Host | null = null;
  let closeApis: (() => Promise<void>) | null = null;
  try {
    runCommand('pnpm', ['exec', 'tsx', 'apps/host/scripts/create-superadmin.ts', 'screens-superadmin@example.com', 'Screens Superadmin'], { input: `${passwords.superadmin}\n${passwords.superadmin}\n`, env });
    host = await startHost(env, base);
    const { seeded, close } = await seed(base, passwords);
    closeApis = close;

    const date = new Date().toLocaleDateString('sv-SE');
    const outDir = join(ROOT, '.superpowers', 'screens', date);
    rmSync(outDir, { recursive: true, force: true });
    mkdirSync(outDir, { recursive: true });
    const { rows, overflows } = await capture(base, seeded, outDir);
    writeFileSync(join(outDir, 'index.md'), [
      `# Screens ${date}`, '', '| id | route | role | state | mode | viewport | file |', '| --- | --- | --- | --- | --- | --- | --- |', ...rows, '',
    ].join('\n'));
    console.log(`screens: ${rows.length} png written to .superpowers/screens/${date}/index.md`);
    if (overflows.length > 0) {
      const report = overflows.map((o) => `  ${o}`).join('\n');
      if (process.env['SCREENS_OVERFLOW'] === 'warn') console.warn(`screens: warning: horizontal overflow (SCREENS_OVERFLOW=warn, not failing):\n${report}`);
      else fail(`horizontal overflow found; every PNG was still written. Fix the layout, or set SCREENS_OVERFLOW=warn to report without failing:\n${report}`);
    }
  } finally {
    await closeApis?.();
    host?.stop();
    rmSync(dataDir, { recursive: true, force: true });
  }
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : String(e));
  process.exit(1);
});
