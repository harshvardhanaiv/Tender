#!/usr/bin/env bash
#
# Database backup: one compressed pg_dump file per run, old ones pruned, and the file checked before it counts as a backup.
#
# Local / dev:   bash scripts/backup_db.sh
# Production:    COMPOSE_ARGS="--env-file .env.production -f docker-compose.prod.yml" bash scripts/backup_db.sh
# Cron (daily, 02:30):  30 2 * * * cd /path/to/Tender_project_v2 && COMPOSE_ARGS="--env-file .env.production -f docker-compose.prod.yml" bash scripts/backup_db.sh >> backups/backup.log 2>&1
#
# Settings (environment): BACKUP_DIR (default ./backups), BACKUP_KEEP (how many to keep, default 14).
# A backup that stays only on the server is not a backup: copy BACKUP_DIR off the machine (object storage, another host).
# Restore check: bash scripts/restore_test.sh   (restores the newest file into a scratch database and counts rows)
set -euo pipefail
cd "$(dirname "$0")/.."

BACKUP_DIR="${BACKUP_DIR:-./backups}"
KEEP="${BACKUP_KEEP:-14}"
# shellcheck disable=SC2206
COMPOSE=(docker compose ${COMPOSE_ARGS:-})
mkdir -p "$BACKUP_DIR"

stamp="$(date -u +%Y%m%dT%H%M%SZ)"
tmp="$BACKUP_DIR/.tenderflow_${stamp}.dump.partial"
final="$BACKUP_DIR/tenderflow_${stamp}.dump"

echo "[backup] $(date -u +%FT%TZ) start -> $final"
# Custom format (-Fc) is compressed and lets pg_restore pick tables. User and database come from the db container's own settings.
"${COMPOSE[@]}" exec -T db sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc --no-owner' > "$tmp"

# A dump that is empty or unreadable must never replace a good one, or count towards the kept files.
if [ ! -s "$tmp" ]; then rm -f "$tmp"; echo "[backup] FAILED: the dump is empty" >&2; exit 1; fi
if ! "${COMPOSE[@]}" exec -T db pg_restore --list < "$tmp" > /dev/null; then
  rm -f "$tmp"; echo "[backup] FAILED: pg_restore cannot read the dump" >&2; exit 1
fi
mv "$tmp" "$final"
echo "[backup] ok: $(du -h "$final" | cut -f1)"

# Prune: keep the newest $KEEP files.
ls -1t "$BACKUP_DIR"/tenderflow_*.dump 2>/dev/null | tail -n +"$((KEEP + 1))" | while read -r old; do
  echo "[backup] prune $old"; rm -f "$old"
done
