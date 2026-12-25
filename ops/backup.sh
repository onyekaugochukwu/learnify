#!/bin/sh
# Learnify backups: run inside the `backup` service (postgres image, so pg_dump matches the server).
#
#   backup.sh run       one backup now: database dump + uploaded files, then prune old ones
#   backup.sh verify    restore the newest dump into a scratch database and check it (a restore drill)
#   backup.sh restore FILE   put a dump back into the live database (asks for confirmation)
#   backup.sh daemon    every day at BACKUP_HOUR: run; every Sunday: verify too
#
# Settings (from .env): BACKUP_HOUR (default 2, server time), BACKUP_KEEP_DAYS (default 14),
# ALERT_WEBHOOK_URL (optional: told about failures). Files go to /backups (./backups on the host).
set -eu

DIR=${BACKUP_DIR:-/backups}
UPLOADS=${UPLOADS_DIR:-/uploads}
KEEP=${BACKUP_KEEP_DAYS:-14}
HOUR=${BACKUP_HOUR:-2}
export PGHOST=${PGHOST:-db} PGUSER=${PGUSER:-learnify} PGDATABASE=${PGDATABASE:-learnify}
export PGPASSWORD=${PGPASSWORD:-${POSTGRES_PASSWORD:-learnify}}
mkdir -p "$DIR/db" "$DIR/uploads"

log() { echo "[backup] $(date -u +%Y-%m-%dT%H:%M:%SZ) $*"; }

alert() {
  log "ALERT: $1"
  if [ -n "${ALERT_WEBHOOK_URL:-}" ]; then
    # Slack and Teams read "text"; Discord reads "content".
    body=$(printf '{"text":"Learnify backup: %s","content":"Learnify backup: %s"}' "$1" "$1" | sed 's/[\r\n]/ /g')
    wget -q -O /dev/null --header="Content-Type: application/json" --post-data="$body" "$ALERT_WEBHOOK_URL" || log "couldn't reach the alert webhook"
  fi
}

status() { printf '{"ok":%s,"at":"%s","what":"%s","detail":"%s"}\n' "$1" "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$2" "$3" > "$DIR/last-$2.json"; }

run() {
  stamp=$(date -u +%Y%m%d-%H%M)
  db="$DIR/db/learnify-$stamp.dump"
  # Custom format: compressed, and pg_restore can restore all or part of it.
  if ! pg_dump --format=custom --no-owner --file="$db.part"; then
    rm -f "$db.part"; status false backup "pg_dump failed"; alert "the database dump failed on $(hostname)"; return 1
  fi
  mv "$db.part" "$db"
  if [ -d "$UPLOADS" ] && [ -n "$(ls -A "$UPLOADS" 2>/dev/null)" ]; then
    up="$DIR/uploads/uploads-$stamp.tar.gz"
    if ! tar -czf "$up.part" -C "$UPLOADS" .; then rm -f "$up.part"; status false backup "uploads archive failed"; alert "archiving uploaded files failed"; return 1; fi
    mv "$up.part" "$up"
  fi
  # Keep KEEP days, but never delete the newest backup.
  find "$DIR/db" -name 'learnify-*.dump' -mtime +"$KEEP" ! -newer "$db" ! -path "$db" -delete
  find "$DIR/uploads" -name 'uploads-*.tar.gz' -mtime +"$KEEP" -delete
  size=$(du -h "$db" | cut -f1)
  status true backup "$(basename "$db") $size"
  log "saved $(basename "$db") ($size)"
}

verify() {
  newest=$(ls -1t "$DIR"/db/learnify-*.dump 2>/dev/null | head -n1 || true)
  [ -n "$newest" ] || { status false verify "no backup to test"; alert "there is no backup to test"; return 1; }
  scratch=learnify_restore_test
  psql -q -d postgres -c "drop database if exists $scratch" -c "create database $scratch" >/dev/null
  if pg_restore --no-owner --exit-on-error -d "$scratch" "$newest" >/dev/null 2>"$DIR/last-verify.err"; then
    counts=$(psql -At -d "$scratch" -c "select (select count(*) from users) || ' users, ' || (select count(*) from courses) || ' courses, ' || (select count(*) from enrollments) || ' enrollments'")
    users=$(psql -At -d "$scratch" -c "select count(*) from users")
    psql -q -d postgres -c "drop database $scratch" >/dev/null
    if [ "$users" -gt 0 ]; then status true verify "$(basename "$newest"): $counts"; log "restore test passed: $counts"; return 0; fi
    status false verify "restored but has no users"; alert "the restore test found an empty database in $(basename "$newest")"; return 1
  fi
  psql -q -d postgres -c "drop database if exists $scratch" >/dev/null
  status false verify "pg_restore failed"; alert "the restore test failed for $(basename "$newest"): $(head -c 300 "$DIR/last-verify.err")"; return 1
}

restore() {
  file=${1:-}
  [ -f "$file" ] || { echo "Usage: backup.sh restore /backups/db/learnify-YYYYMMDD-HHMM.dump"; exit 1; }
  echo "This replaces everything in the live database '$PGDATABASE' with $file."
  echo "Stop the app first:  docker compose stop app realtime maintenance"
  printf "Type RESTORE to continue: "; read -r answer
  [ "$answer" = "RESTORE" ] || { echo "Cancelled."; exit 1; }
  pg_restore --clean --if-exists --no-owner --exit-on-error -d "$PGDATABASE" "$file"
  echo "Database restored. For uploaded files:  tar -xzf /backups/uploads/uploads-<same stamp>.tar.gz -C /uploads"
  echo "Then start the app again:  docker compose up -d"
}

daemon() {
  log "started: daily at ${HOUR}:00, keeping ${KEEP} days"
  last=""
  while true; do
    today=$(date +%Y-%m-%d)
    if [ "$(expr "$(date +%H)" + 0)" -ge "$HOUR" ] && [ "$last" != "$today" ]; then
      run || true
      [ "$(date +%u)" = 7 ] && { verify || true; }
      last=$today
    fi
    sleep 300
  done
}

case "${1:-daemon}" in
  run) run ;;
  verify) verify ;;
  restore) shift; restore "${1:-}" ;;
  daemon) daemon ;;
  *) echo "Usage: backup.sh run|verify|restore FILE|daemon"; exit 1 ;;
esac
