#!/usr/bin/env bash
#
# Restore check: load the newest backup (or the file given) into a throwaway database, compare row counts for the main tables with the
# live database, then drop the throwaway database. It never touches the live database's data.
#
#   bash scripts/restore_test.sh                       # newest file in ./backups
#   bash scripts/restore_test.sh backups/tenderflow_20261130T090000Z.dump
#   COMPOSE_ARGS="--env-file .env.production -f docker-compose.prod.yml" bash scripts/restore_test.sh
#
# Run it monthly and after any change to the backup job. A backup nobody has restored is only a hope.
set -euo pipefail
cd "$(dirname "$0")/.."

BACKUP_DIR="${BACKUP_DIR:-./backups}"
# shellcheck disable=SC2206
COMPOSE=(docker compose ${COMPOSE_ARGS:-})
file="${1:-$(ls -1t "$BACKUP_DIR"/tenderflow_*.dump 2>/dev/null | head -n 1)}"
[ -n "$file" ] && [ -s "$file" ] || { echo "[restore-test] no backup file found" >&2; exit 1; }
scratch="restore_check_$(date -u +%Y%m%d%H%M%S)"
TABLES="tenders_master contract_awards suppliers buyer_stats planning_applications funding_opportunities users"

psql_db() { "${COMPOSE[@]}" exec -T db sh -c "psql -U \"\$POSTGRES_USER\" -d $1 -At -c \"$2\""; }
cleanup() { "${COMPOSE[@]}" exec -T db sh -c "psql -U \"\$POSTGRES_USER\" -d postgres -c 'DROP DATABASE IF EXISTS $scratch'" >/dev/null 2>&1 || true; }
trap cleanup EXIT

echo "[restore-test] restoring $file into $scratch"
"${COMPOSE[@]}" exec -T db sh -c "psql -U \"\$POSTGRES_USER\" -d postgres -c 'CREATE DATABASE $scratch'" >/dev/null
"${COMPOSE[@]}" exec -T db sh -c "pg_restore -U \"\$POSTGRES_USER\" -d $scratch --no-owner --exit-on-error" < "$file"

fail=0
printf '%-26s %12s %12s\n' table live restored
for t in $TABLES; do
  live="$("${COMPOSE[@]}" exec -T db sh -c "psql -U \"\$POSTGRES_USER\" -d \"\$POSTGRES_DB\" -At -c 'select count(*) from $t'" 2>/dev/null || echo "?")"
  rest="$(psql_db "$scratch" "select count(*) from $t" 2>/dev/null || echo "?")"
  printf '%-26s %12s %12s\n' "$t" "$live" "$rest"
  # The live database moves on after the backup, so restored may be lower; an empty or missing table is the failure.
  if [ "$rest" = "?" ] || { [ "$live" != "?" ] && [ "$live" != "0" ] && [ "$rest" = "0" ]; }; then fail=1; fi
done
if [ "$fail" = 1 ]; then echo "[restore-test] FAILED: a table is missing or empty after restore" >&2; exit 1; fi
echo "[restore-test] ok: the backup restores and holds data"
