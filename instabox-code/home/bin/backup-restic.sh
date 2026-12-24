#!/usr/bin/env bash
# Encrypted backup of user data to MEGA (primary) with a B2 mirror.
# Retention is intentionally permanent: no forget/prune.
set -euo pipefail

export PATH=/data/home/.local/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
export HOME=/data/home
export RCLONE_CONFIG=/data/home/.config/rclone/rclone.conf
export RESTIC_REPOSITORY='rclone:mega:OpenCode-Backup/restic-full'
export RESTIC_PASSWORD_FILE=/data/restic/password
export RESTIC_CACHE_DIR=/data/restic-cache

LOG=/data/restic-backup.log
log() { printf '%s %s\n' "$(date -u +%FT%TZ)" "$*"; }

exec >>"$LOG" 2>&1
log "=== backup start ==="

if [ ! -s "$RESTIC_PASSWORD_FILE" ]; then
  log "ERROR: missing $RESTIC_PASSWORD_FILE"
  exit 1
fi

exec 9>/data/restic/backup.lock
if ! flock -n 9; then
  log "another backup is already running; exiting"
  exit 0
fi

# Consistent copy of the live opencode SQLite database while the server runs.
DB_SRC=/data/home/.local/share/opencode/opencode.db
DB_DST=/data/state/opencode.db.backup
for attempt in 1 2 3; do
  if /usr/bin/python3.13 - "$DB_SRC" "$DB_DST" <<'PY'
import sqlite3, sys
src, dst = sys.argv[1], sys.argv[2]
con = sqlite3.connect(src)
out = sqlite3.connect(dst)
try:
    con.backup(out)
finally:
    out.close()
    con.close()
PY
  then
    chmod 600 "$DB_DST"
    log "consistent opencode db copy: $(stat -c%s "$DB_DST") bytes"
    break
  fi
  if [ "$attempt" = 3 ]; then
    log "ERROR: could not create a consistent opencode db copy; aborting backup"
    exit 1
  fi
  sleep 2
done

PATHS=(
  /data/home
  /data/workspace
  /data/config
  /data/state
  /data/logs
  /data/opencode
)

EXCLUDES=(
  --exclude /data/home/.npm
  --exclude /data/home/.cache
  --exclude /data/home/.config/chromium
  --exclude /data/home/.config/chromium-headless
  --exclude /data/workspace/.tmp-xuq
  --exclude /data/home/.local/share/opencode/opencode.db
  --exclude /data/home/.local/share/opencode/opencode.db-wal
  --exclude /data/home/.local/share/opencode/opencode.db-shm
  --exclude '**/node_modules/.cache'
  --exclude '**/__pycache__'
  --exclude '**/*.pyc'
  --exclude '**/miniflare-wobs-trace-store/**'
  --exclude /data/home/.local/share/Trash
)

log "starting restic backup"
restic backup "${PATHS[@]}" "${EXCLUDES[@]}" \
  --tag daily \
  --host "$(hostname)"

log "checking repository structure"
restic check

if rclone lsd b2:OpenCode-App-Backup >/dev/null 2>&1; then
  log "mirroring repository to B2"
  if rclone sync mega:OpenCode-Backup/restic-full \
       b2:OpenCode-App-Backup/restic-full --delete --transfers 4 --checkers 8; then
    log "B2 mirror ok"
  else
    log "WARNING: B2 mirror failed; the MEGA backup is complete"
  fi
else
  log "B2 bucket not reachable; skipping mirror"
fi

log "=== backup done ==="
restic snapshots --compact
restic stats --mode raw-data latest 2>/dev/null || true