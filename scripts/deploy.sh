#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
bash scripts/backup.sh
git pull --ff-only
pnpm install --frozen-lockfile
pnpm build
pm2 startOrReload ecosystem.config.cjs
sleep 3
PORT="$(grep -E '^PORT=' .env | cut -d= -f2 || echo 3101)"
curl -fsS "http://127.0.0.1:${PORT:-3101}/api/health" && echo && echo "[deploy] OK"
