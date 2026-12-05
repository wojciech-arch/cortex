#!/usr/bin/env bash
set -euo pipefail
# Backups hold every journal: owner-only files and directories.
umask 077
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DATA_DIR="${DATA_DIR:-$ROOT/data}"
BACKUP_ROOT="${BACKUP_ROOT:-$ROOT/backups}"
BACKUP_DIR="$BACKUP_ROOT/$(date +%Y%m%d_%H%M%S)"
SQLITE="$ROOT/packages/platform/db/node_modules/better-sqlite3"
RETENTION_DAYS=7
MAX_BACKUPS=10

if [ ! -d "$DATA_DIR" ]; then echo "[backup] No data dir at $DATA_DIR, skipping"; exit 0; fi
mkdir -p "$BACKUP_DIR"
find "$DATA_DIR" -name '*.db' | while read -r DB; do
  REL="${DB#$DATA_DIR/}"
  mkdir -p "$BACKUP_DIR/$(dirname "$REL")"
  TMP="$BACKUP_DIR/$REL.tmp"
  # SQLite online backup: a consistent snapshot that includes WAL contents, safe while the app keeps writing.
  node -e '
    const Database = require(process.argv[3]);
    const db = new Database(process.argv[1], { fileMustExist: true });
    db.backup(process.argv[2]).then(
      () => db.close(),
      (err) => { db.close(); console.error(`[backup] ${process.argv[1]} failed: ${err.message}. Check disk space and permissions, then rerun pnpm backup:db.`); process.exit(1); },
    );' "$DB" "$TMP" "$SQLITE"
  gzip -c "$TMP" > "$BACKUP_DIR/$REL.gz"
  rm -f "$TMP"
done
echo "[backup] Created $BACKUP_DIR ($(du -sh "$BACKUP_DIR" | cut -f1))"
find "$BACKUP_ROOT" -mindepth 1 -maxdepth 1 -type d -mtime +$RETENTION_DAYS -exec rm -rf {} +
ls -1dt "$BACKUP_ROOT"/*/ 2>/dev/null | tail -n +$((MAX_BACKUPS + 1)) | xargs rm -rf
