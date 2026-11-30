# Backup and recovery

## What exists
- `scripts/backup_db.sh`: one compressed `pg_dump` (custom format) per run into `backups/`, checked with `pg_restore --list` before it counts, newest 14 kept (`BACKUP_KEEP`). Failed or empty dumps never replace a good one.
- `scripts/restore_test.sh`: restores the newest backup into a throwaway database, compares row counts of the main tables with the live database, then drops the throwaway database. The live database is not changed.
- Tested 30 Nov 2026 on the dev database: 973 MB database, 111 MB dump, 56 s to dump, 96 s to restore, row counts identical for all seven checked tables.

## Production setup (one-off, on the server)
1. `mkdir -p backups` in the app folder.
2. Add a daily cron job:
   `30 2 * * * cd /path/to/Tender_project_v2 && COMPOSE_ARGS="--env-file .env.production -f docker-compose.prod.yml" bash scripts/backup_db.sh >> backups/backup.log 2>&1`
3. **Copy `backups/` off the server** (object storage or another host). A backup on the same disk is lost with the disk. Not done yet: this needs your choice of destination.
4. Run `bash scripts/restore_test.sh` once a month and after any change to the job.

## Restoring for real
1. Stop the app container (`docker compose stop app`), keep the db container running.
2. Create an empty database, restore, then switch the app to it:
   `docker compose exec -T db sh -c 'pg_restore -U "$POSTGRES_USER" -d <new_db> --no-owner' < backups/<file>.dump`
3. Point `POSTGRES_DB` / `DB_NAME` at the restored database, start the app, check `/api/health`.

## Not covered
- Files outside the database (uploaded documents on disk, `firebase-service-account.json`, `.env.production`). Back these up separately.
- Point-in-time recovery: a daily dump loses up to a day of data. If that is too much, add WAL archiving later.
- Stripe and Firebase hold their own data and are not part of this backup.
