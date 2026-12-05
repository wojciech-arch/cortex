#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DATA_DIR="${DATA_DIR:-$ROOT/data}"
BACKUP_DIR="$ROOT/backups/$(date +%Y%m%d_%H%M%S)"
RETENTION_DAYS=7
MAX_BACKUPS=10

if [ ! -d "$DATA_DIR" ]; then echo "[backup] No data dir at $DATA_DIR, skipping"; exit 0; fi
mkdir -p "$BACKUP_DIR"
find "$DATA_DIR" -name '*.db' | while read -r DB; do
  node -e 'const D=require(process.argv[2]); const d=new D(process.argv[1]); d.pragma("wal_checkpoint(TRUNCATE)"); d.close();' "$DB" "$ROOT/packages/platform/db/node_modules/better-sqlite3" || echo "[backup] WAL checkpoint failed for $DB, copying anyway"
  REL="${DB#$DATA_DIR/}"
  mkdir -p "$BACKUP_DIR/$(dirname "$REL")"
  gzip -c "$DB" > "$BACKUP_DIR/$REL.gz"
done
echo "[backup] Created $BACKUP_DIR ($(du -sh "$BACKUP_DIR" | cut -f1))"
find "$ROOT/backups" -mindepth 1 -maxdepth 1 -type d -mtime +$RETENTION_DAYS -exec rm -rf {} +
ls -1dt "$ROOT"/backups/*/ 2>/dev/null | tail -n +$((MAX_BACKUPS + 1)) | xargs rm -rf
