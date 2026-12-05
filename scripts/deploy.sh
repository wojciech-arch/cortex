#!/usr/bin/env bash
set -euo pipefail

# Bash reads the whole function before running it, so the git pull below can rewrite this file safely.
main() {
  cd "$(dirname "$0")/.."
  bash scripts/backup.sh
  git pull --ff-only
  pnpm install --frozen-lockfile
  pnpm build
  pm2 startOrReload ecosystem.config.cjs
  sleep 3
  local port health
  port="$(node -p "require('./ecosystem.config.cjs').apps[0].env.PORT || 3102")"
  health="$(curl -fsS "http://127.0.0.1:${port}/api/health")"
  echo "$health"
  node scripts/check-health.mjs "$health"
  echo "[deploy] OK"
}

main "$@"
