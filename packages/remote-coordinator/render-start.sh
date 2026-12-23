#!/usr/bin/env bash
# Render free-tier start command for the OpenCode Remote Coordinator.
#
# Runs on Render's $PORT (repo root is the cwd). Installs rclone best-effort,
# generates an rclone.conf from B2 app-key creds if provided, then bootstraps
# content from B2 and runs the leased content-sync watcher before
# foreground `serve`. Content sync is opt-in and never blocks serve.
#
# Render Free: ephemeral filesystem, no /var/data, no sudo. All writable
# paths are under $HOME. Content store is restored from B2 on every
# start, so ephemeral storage is fine.
#
# Set in Render dashboard (never committed): CONTENT_KEY_B64,
# CONTENT_B2_REMOTE=b2:<bucket>, CONTENT_B2_KEY_ID, CONTENT_B2_APP_KEY,
# plus COORD_INGRESS_TOKEN and OPENCODE_SERVER_PASSWORD.

set -uo pipefail

PORT="${PORT:-8080}"
BIN_PATH="./.runtime/opencode-bin"
SYNC="packages/remote-coordinator/bin/content-sync.mjs"
SERVE="packages/remote-coordinator/bin/remote-coordinator.mjs"
STORE="$HOME/.content-sync-store"
CONTENT_HOME_ROOT="${CONTENT_HOME_ROOT:-$HOME}"
[ -n "$CONTENT_HOME_ROOT" ] || CONTENT_HOME_ROOT="$HOME"
CONTENT_TMP_ROOT="${CONTENT_TMP_ROOT:-$HOME/tmp/opencode}"
LOG_DIR="$HOME/logs"
mkdir -p "$LOG_DIR" "$(dirname "$STORE")" "$CONTENT_TMP_ROOT"

echo "startup: HOME=$HOME PORT=$PORT store=$STORE homeRoot=$CONTENT_HOME_ROOT tmpRoot=$CONTENT_TMP_ROOT" >> "$LOG_DIR/content-sync.log" 2>&1 || true

# --- rclone: install best-effort (no root/sudo needed) ----------------------
if ! command -v rclone >/dev/null 2>&1 && [ ! -x "$HOME/rclone" ]; then
  RCLONE_ZIP="$HOME/rclone-download.zip"
  curl -fsSL https://downloads.rclone.org/rclone-current-linux-amd64.zip -o "$RCLONE_ZIP" \
    && (cd "$HOME" && unzip -o "$RCLONE_ZIP") \
    && cp "$HOME"/rclone-*-linux-amd64/rclone "$HOME/rclone" && chmod +x "$HOME/rclone" \
    && rm -f "$RCLONE_ZIP" \
    && echo "rclone: installed at $HOME/rclone" || echo "rclone: install failed" || true
fi
# Ensure locally-installed rclone is on PATH for bootstrap_sync subprocesses.
export PATH="$HOME:$PATH"

# --- rclone config from B2 app key -----------------------------------------
if [ -n "${CONTENT_B2_KEY_ID:-}" ] && [ -n "${CONTENT_B2_APP_KEY:-}" ]; then
  cat > "$(dirname "$STORE")/rclone.conf" <<EOF
[b2]
type = b2
account = $CONTENT_B2_KEY_ID
key = $CONTENT_B2_APP_KEY
EOF
  chmod 600 "$(dirname "$STORE")/rclone.conf"
  export RCLONE_CONFIG="$(dirname "$STORE")/rclone.conf"
fi

# --- rclone config from secondary remote(s). Supports:
#   mega.io:        CONTENT_SECONDARY_REMOTE + CONTENT_SECONDARY_USER + CONTENT_SECONDARY_PASS
#   Dropbox:        CONTENT_DROPBOX_TOKEN (OAuth token from rclone config)
#   Proton Drive:    CONTENT_PROTON_USER + CONTENT_PROTON_PASS
#   pCloud:          CONTENT_PCLOUD_USER + CONTENT_PCLOUD_PASS
# Multiple secondaries via CONTENT_SECONDARY_REMOTES (comma-separated list of
# remote names, e.g. "dropbox,protondrive,pcloud").
if [ -n "${CONTENT_SECONDARY_REMOTE:-}" ] || [ -n "${CONTENT_SECONDARY_REMOTES:-}" ]; then
  SEC_USER="${CONTENT_SECONDARY_USER:-}"
  SEC_PASS="${CONTENT_SECONDARY_PASS:-}"
  if [ -z "$SEC_USER" ] || [ -z "$SEC_PASS" ]; then
    M_EMAIL="$(cat /data/home/.config/opencode/.mega_email 2>/dev/null || echo '')"
    M_PASS="$(cat /data/home/.config/opencode/.mega_password 2>/dev/null || echo '')"
    if [ -n "$M_EMAIL" ] && [ -n "$M_PASS" ]; then
      SEC_USER="$M_EMAIL"
      SEC_PASS="$M_PASS"
    fi
  fi
  if [ -n "$SEC_USER" ] && [ -n "$SEC_PASS" ]; then
    RCLONE_OBSURED="$(rclone obscure "$SEC_PASS" 2>/dev/null || echo '')"
    if [ -z "$RCLONE_OBSURED" ] || [ "$RCLONE_OBSURED" = "$SEC_PASS" ]; then
      RCLONE_PASS="$SEC_PASS"
    else
      RCLONE_PASS="$RCLONE_OBSURED"
    fi
    cat >> "$(dirname "$STORE")/rclone.conf" <<EOF

[mega]
type = mega
user = $SEC_USER
pass = $RCLONE_PASS
EOF
    chmod 600 "$(dirname "$STORE")/rclone.conf"
    export RCLONE_CONFIG="$(dirname "$STORE")/rclone.conf"
  fi
  # Dropbox: OAuth token (from rclone config create dropbox)
  if [ -n "${CONTENT_DROPBOX_TOKEN:-}" ]; then
    cat >> "$(dirname "$STORE")/rclone.conf" <<EOF

[dropbox]
type = dropbox
token = ${CONTENT_DROPBOX_TOKEN}
EOF
    chmod 600 "$(dirname "$STORE")/rclone.conf"
    export RCLONE_CONFIG="$(dirname "$STORE")/rclone.conf"
  fi
  # Proton Drive: username + password
  if [ -n "${CONTENT_PROTON_USER:-}" ] && [ -n "${CONTENT_PROTON_PASS:-}" ]; then
    RCLONE_PROTON_OBSURED="$(rclone obscure "$CONTENT_PROTON_PASS" 2>/dev/null || echo '')"
    if [ -z "$RCLONE_PROTON_OBSURED" ] || [ "$RCLONE_PROTON_OBSURED" = "$CONTENT_PROTON_PASS" ]; then
      RCLONE_PROTON_PASS="$CONTENT_PROTON_PASS"
    else
      RCLONE_PROTON_PASS="$RCLONE_PROTON_OBSURED"
    fi
    cat >> "$(dirname "$STORE")/rclone.conf" <<EOF

[protondrive]
type = protondrive
username = ${CONTENT_PROTON_USER}
password = ${RCLONE_PROTON_PASS}
EOF
    chmod 600 "$(dirname "$STORE")/rclone.conf"
    export RCLONE_CONFIG="$(dirname "$STORE")/rclone.conf"
  fi
  # pCloud: username + password
  if [ -n "${CONTENT_PCLOUD_USER:-}" ] && [ -n "${CONTENT_PCLOUD_PASS:-}" ]; then
    RCLONE_PCLOUD_OBSURED="$(rclone obscure "$CONTENT_PCLOUD_PASS" 2>/dev/null || echo '')"
    if [ -z "$RCLONE_PCLOUD_OBSURED" ] || [ "$RCLONE_PCLOUD_OBSURED" = "$CONTENT_PCLOUD_PASS" ]; then
      RCLONE_PCLOUD_PASS="$CONTENT_PCLOUD_PASS"
    else
      RCLONE_PCLOUD_PASS="$RCLONE_PCLOUD_OBSURED"
    fi
    cat >> "$(dirname "$STORE")/rclone.conf" <<EOF

[pcloud]
type = pcloud
username = ${CONTENT_PCLOUD_USER}
password = ${RCLONE_PCLOUD_PASS}
EOF
    chmod 600 "$(dirname "$STORE")/rclone.conf"
    export RCLONE_CONFIG="$(dirname "$STORE")/rclone.conf"
  fi
fi

echo "rclone: $(command -v rclone || echo MISSING) $("$HOME/rclone" version 2>/dev/null | head -1 || true)"
echo "RCLONE_CONFIG: ${RCLONE_CONFIG:-UNSET}"

# --- content sync (opt-in; never blocks serve). The watcher holds a TTL
# writer lease in the content remote, so exactly one node does destructive
# sync at a time; if the holder stops renewing, another node takes over.
CONTENT_ACTIVE=0
if [ -n "${CONTENT_KEY_B64:-}" ] && [ -n "${CONTENT_B2_REMOTE:-}" ]; then
  CONTENT_ACTIVE=1
fi

WATCH_PID=""
if [ "$CONTENT_ACTIVE" = 1 ]; then
  echo "startup: content sync active (key+remotes configured)" >> "$LOG_DIR/content-sync.log" 2>&1 || true
  echo "startup: initiating bootstrap_sync()"
  
  bootstrap_sync() {
    node "$SYNC" bootstrap \
      --store "$STORE" \
      --root home="$CONTENT_HOME_ROOT" --root tmp="$CONTENT_TMP_ROOT" \
      --key-env CONTENT_KEY_B64 \
      --b2-remote "${CONTENT_B2_REMOTE:-}" --b2-path coord-content/store \
    --secondary-remotes "${CONTENT_SECONDARY_REMOTES:-}" --secondary-path "${CONTENT_SECONDARY_PATH:-}" \

      --no-git --skip-if-ready 2>&1 | tee -a "$LOG_DIR/content-sync.log"
  }
  
  if bootstrap_sync; then
    echo "bootstrap: content ready from remote" >> "$LOG_DIR/content-sync.log" 2>&1 || true
    echo "startup: launching content sync watcher"
    node "$SYNC" watch \
      --store "$STORE" \
      --root home="$CONTENT_HOME_ROOT" --root tmp="$CONTENT_TMP_ROOT" \
      --key-env CONTENT_KEY_B64 \
      --b2-remote "${CONTENT_B2_REMOTE:-}" --b2-path coord-content/store \
    --secondary-remotes "${CONTENT_SECONDARY_REMOTES:-}" --secondary-path "${CONTENT_SECONDARY_PATH:-}" \

      --no-git --allow-local \
      --debounce-ms 20000 --interval-ms 10000 --retry-every-ms 60000 \
      >> "$LOG_DIR/content-sync.log" 2>&1 &
    WATCH_PID=$!
  else
    echo "bootstrap: failed (remote empty or unreachable); checking for local content" >> "$LOG_DIR/content-sync.log" 2>&1 || true
    if [ -n "$(find "$CONTENT_HOME_ROOT" "$CONTENT_TMP_ROOT" -type f 2>/dev/null | head -n 1)" ]; then
      echo "bootstrap: local content present; uploading once (sync)" >> "$LOG_DIR/content-sync.log" 2>&1 || true
      node "$SYNC" sync \
        --store "$STORE" \
        --root home="$CONTENT_HOME_ROOT" --root tmp="$CONTENT_TMP_ROOT" \
        --key-env CONTENT_KEY_B64 \
        --b2-remote "${CONTENT_B2_REMOTE:-}" --b2-path coord-content/store \
    --secondary-remotes "${CONTENT_SECONDARY_REMOTES:-}" --secondary-path "${CONTENT_SECONDARY_PATH:-}" \
  
        --no-git >> "$LOG_DIR/content-sync.log" 2>&1 || true
      node "$SYNC" watch \
        --store "$STORE" \
        --root home="$CONTENT_HOME_ROOT" --root tmp="$CONTENT_TMP_ROOT" \
        --key-env CONTENT_KEY_B64 \
        --b2-remote "${CONTENT_B2_REMOTE:-}" --b2-path coord-content/store \
    --secondary-remotes "${CONTENT_SECONDARY_REMOTES:-}" --secondary-path "${CONTENT_SECONDARY_PATH:-}" \
  
        --no-git --allow-local \
        --debounce-ms 20000 --interval-ms 10000 --retry-every-ms 60000 \
        >> "$LOG_DIR/content-sync.log" 2>&1 &
      WATCH_PID=$!
    else
      echo "bootstrap: no local content; retrying bootstrap in background" >> "$LOG_DIR/content-sync.log" 2>&1 || true
      (
        until bootstrap_sync; do
          echo "bootstrap: retrying in 60s" >> "$LOG_DIR/content-sync.log" 2>&1 || true
          sleep 60
        done
        node "$SYNC" watch \
          --store "$STORE" \
          --root home="$CONTENT_HOME_ROOT" --root tmp="$CONTENT_TMP_ROOT" \
          --key-env CONTENT_KEY_B64 \
          --b2-remote "${CONTENT_B2_REMOTE:-}" --b2-path coord-content/store \
    --secondary-remotes "${CONTENT_SECONDARY_REMOTES:-}" --secondary-path "${CONTENT_SECONDARY_PATH:-}" \
    
          --no-git --allow-local \
          --debounce-ms 20000 --interval-ms 10000 --retry-every-ms 60000 \
          >> "$LOG_DIR/content-sync.log" 2>&1 &
      ) &
      WATCH_PID=$!
    fi
  fi
else
  echo "startup: CONTENT_KEY_B64 or remotes unset; content sync disabled" >> "$LOG_DIR/content-sync.log" 2>&1 || true
fi

# Ensure serve reads ready.json from the SAME store dir the bootstrap wrote to.
export CONTENT_STORE_DIR="$STORE"

echo "startup: starting serve on port $PORT (store=$CONTENT_STORE_DIR)" >> "$LOG_DIR/content-sync.log" 2>&1 || true

trap 'if [ -n "${WATCH_PID:-}" ]; then kill "$WATCH_PID" 2>/dev/null || true; wait "$WATCH_PID" 2>/dev/null || true; fi' EXIT

exec node "$SERVE" serve \
  --binary "$BIN_PATH" \
  --origin-auth-token-env COORD_INGRESS_TOKEN \
  --ingress-port "${PORT:-8080}" \
  --daemon-password-env OPENCODE_SERVER_PASSWORD
