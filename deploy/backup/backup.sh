#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$ROOT"
set -a; . ./.env; set +a
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
OUT="${BACKUP_DIR:-$ROOT/backups}"
mkdir -p "$OUT"
docker compose exec -T db pg_dump -U "${POSTGRES_USER:-spark_pass}" \
  -d "${POSTGRES_DB:-deepin_sync}" --format=custom --no-owner \
  > "$OUT/deepin-sync-$STAMP.dump"
sha256sum "$OUT/deepin-sync-$STAMP.dump" > "$OUT/deepin-sync-$STAMP.dump.sha256"
echo "Backup written: $OUT/deepin-sync-$STAMP.dump"
