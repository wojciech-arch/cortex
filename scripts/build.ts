import { execFileSync } from 'node:child_process';
import { cpSync, rmSync, readdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { renderRegistries, type AppPkg } from './registry';

const root = join(import.meta.dirname, '..');
const appsDir = join(root, 'packages', 'apps');

function run(args: string[]): boolean {
  try {
    execFileSync('pnpm', args, { cwd: root, stdio: 'inherit' });
    return true;
  } catch {
    return false;
  }
}

const candidates: AppPkg[] = existsSync(appsDir)
  ? readdirSync(appsDir).flatMap((dir) => {
      const file = join(appsDir, dir, 'package.json');
      if (!existsSync(file)) return [];
      const pkg = JSON.parse(readFileSync(file, 'utf8')) as { name?: unknown };
      return typeof pkg.name === 'string' ? [{ slug: dir, pkg: pkg.name }] : [];
    })
  : [];

const passed: AppPkg[] = [];
const failed: string[] = [];
for (const app of candidates) {
  const ok = run(['--filter', app.pkg, 'typecheck']) && run(['--filter', app.pkg, 'test']);
  (ok ? passed : failed).push(ok ? app : app.slug);
}

const { host, web } = renderRegistries(passed);
writeFileSync(join(root, 'apps/host/src/registry.generated.ts'), host);
writeFileSync(join(root, 'apps/web/src/registry.generated.ts'), web);
rmSync(join(root, 'apps/web/public/apps'), { recursive: true, force: true });
for (const app of passed) {
  const src = join(appsDir, app.slug, 'public');
  if (existsSync(src)) cpSync(src, join(root, 'apps/web/public/apps', app.slug), { recursive: true });
}

if (!run(['--filter', '@cortex/host', 'build']) || !run(['--filter', '@cortex/web', 'build'])) {
  console.error('[build] Platform build failed. The deploy stops here; fix the error above.');
  process.exit(1);
}
console.log(`[build] apps included: ${passed.map((a) => a.slug).join(', ') || 'none'}`);
if (failed.length) console.warn(`[build] apps EXCLUDED (typecheck or tests failed): ${failed.join(', ')}`);
