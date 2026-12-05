#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
bash scripts/backup.sh
git pull --ff-only
pnpm install --frozen-lockfile
pnpm build
pm2 startOrReload ecosystem.config.cjs
sleep 3
PORT="$(node -p "require('./ecosystem.config.cjs').apps[0].env.PORT || 3102")"
curl -fsS "http://127.0.0.1:${PORT}/api/health" && echo && echo "[deploy] OK"
