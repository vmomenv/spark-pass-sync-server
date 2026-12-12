#!/usr/bin/env bash
set -euo pipefail
if [ $# -ne 1 ]; then echo "Usage: $0 <backup.dump>"; exit 1; fi
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$ROOT"; set -a; . ./.env; set +a
[ -f "$1" ] || { echo "Backup not found"; exit 1; }
read -r -p "Type RESTORE to replace the database: " confirm
[ "$confirm" = "RESTORE" ] || exit 1
docker compose stop server
docker compose exec -T db pg_restore -U "${POSTGRES_USER:-spark_pass}" \
  -d "${POSTGRES_DB:-deepin_sync}" --clean --if-exists --no-owner < "$1"
docker compose start server
echo "Restore complete."
