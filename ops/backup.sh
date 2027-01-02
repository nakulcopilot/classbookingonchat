#!/usr/bin/env bash
# Daily Postgres backup for ClassBookingOnChat VPS. Run as root via cron/systemd timer.
# Keeps 14 daily + 8 weekly. Copy off-box (rclone/scp) — a backup on same disk is not a backup.
set -euo pipefail
: "${DATABASE_URL:?set DATABASE_URL (from systemd EnvironmentFile, never commit)}"
DIR="${BACKUP_DIR:-/var/backups/classbooking}";mkdir -p "$DIR"
STAMP=$(date +%F);OUT="$DIR/classbooking-$STAMP.dump"
pg_dump --format=custom --no-owner "$DATABASE_URL" > "$OUT.tmp" && mv "$OUT.tmp" "$OUT"
gzip -f "$OUT";chmod 600 "$OUT.gz"
# Sunday copy becomes weekly
[ "$(date +%u)" = 7 ] && cp "$OUT.gz" "$DIR/weekly-$STAMP.dump.gz"
find "$DIR" -name 'classbooking-*.dump.gz' -mtime +14 -delete
find "$DIR" -name 'weekly-*.dump.gz' -mtime +56 -delete
echo "backup ok $OUT.gz $(stat -c%s "$OUT.gz") bytes"
# Restore drill (monthly, to a scratch DB — never over production):
#   createdb classbooking_restore_test
#   gunzip -c classbooking-YYYY-MM-DD.dump.gz | pg_restore --no-owner -d classbooking_restore_test
#   psql classbooking_restore_test -c "select count(*) from studios;"
