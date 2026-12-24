#!/usr/bin/env bash
# Railway free-tier start command for the OpenCode Remote Coordinator.
#
# Downloads the pinned OpenCode binary (not in git) then runs `serve` behind
# the authenticated ingress. Content sync (bootstrap + leased watcher) runs
# only when CONTENT_KEY_B64 and at least one content remote are configured;
# otherwise this behaves exactly like the previous simplified command.
#
# Content sync is opt-in and non-blocking:
#   * bootstrap restores app content from B2 (primary) before serve so
#     /readyz reports content-ready as soon as possible;
#   * the watcher holds a TTL writer lease stored in the content remote, so
#     exactly one node does destructive sync at a time; if the holder stops
#     renewing, another node takes over (auto failover);
#   * bootstrap/lease failures never block serve — /readyz returns 503 until
#     content is ready and the Cloudflare Worker fails over to the other node.
#
# All secrets come from Railway dashboard service variables (never committed).
# Owner steps: set CONTENT_KEY_B64 (32-byte base64), CONTENT_B2_REMOTE=b2:<bucket>,
# CONTENT_B2_KEY_ID, CONTENT_B2_APP_KEY (B2 app key — rotate the exposed one!),
# plus COORD_INGRESS_TOKEN and OPENCODE_SERVER_PASSWORD.

set -uo pipefail

PORT="${PORT:-8080}"
BIN_DIR=".runtime"
BIN_PATH="$BIN_DIR/opencode-bin"
STORE="${CONTENT_STORE_DIR:-/data/.content-sync/store}"
CONTENT_HOME_ROOT="${CONTENT_HOME_ROOT:-$HOME}"
[ -n "$CONTENT_HOME_ROOT" ] || CONTENT_HOME_ROOT="/data/home"
CONTENT_TMP_ROOT="${CONTENT_TMP_ROOT:-/data/tmp/opencode}"
LOG_DIR="/data/logs"
mkdir -p "$LOG_DIR" "$(dirname "$STORE")"

echo "startup: HOME=$HOME PORT=$PORT store=$STORE homeRoot=$CONTENT_HOME_ROOT tmpRoot=$CONTENT_TMP_ROOT" >> /data/startup.log 2>&1 || true

# --- rclone: install best-effort (no root/sudo needed) ----------------------
if ! command -v rclone >/dev/null 2>&1; then
  RCLONE_DIR="$HOME/.rclone-bin"
  RCLONE_ZIP="$HOME/rclone-download.zip"
  RCLONE_LOG="/data/logs/rclone-install.log"
  mkdir -p "$RCLONE_DIR"
  echo "rclone-install: starting" >> "$RCLONE_LOG" 2>&1 || true
  if curl -fsSL https://downloads.rclone.org/rclone-current-linux-amd64.zip -o "$RCLONE_ZIP" >> "$RCLONE_LOG" 2>&1; then
    extracted=0
    if command -v unzip >/dev/null 2>&1; then
      (cd "$RCLONE_DIR" && unzip -o "$RCLONE_ZIP" >> "$RCLONE_LOG" 2>&1) && extracted=1
    fi
    if [ "$extracted" = 0 ] && command -v python3 >/dev/null 2>&1; then
      python3 -c "import zipfile,sys; zipfile.ZipFile(sys.argv[1]).extractall(sys.argv[2])" "$RCLONE_ZIP" "$RCLONE_DIR" >> "$RCLONE_LOG" 2>&1 && extracted=1
    fi
    if [ "$extracted" = 0 ] && command -v bsdtar >/dev/null 2>&1; then
      bsdtar -xf "$RCLONE_ZIP" -C "$RCLONE_DIR" >> "$RCLONE_LOG" 2>&1 && extracted=1
    fi
    
    RCLONE_BIN=$(find "$RCLONE_DIR" -maxdepth 2 -type f -name rclone -perm -u+x 2>/dev/null | head -n 1)
    if [ -n "$RCLONE_BIN" ]; then
      cp "$RCLONE_BIN" "$HOME/rclone" && chmod +x "$HOME/rclone" \
        && echo "rclone: installed at $HOME/rclone" >> /data/logs/startup.log 2>&1 || true
    else
      echo "rclone-install: extraction failed (unzip=$(command -v unzip || echo no) python3=$(command -v python3 || echo no))" >> "$RCLONE_LOG" 2>&1 || true
    fi
    rm -f "$RCLONE_ZIP"
  else
    echo "rclone-install: download failed" >> "$RCLONE_LOG" 2>&1 || true
  fi
fi
# Ensure locally-installed rclone is on PATH for bootstrap_sync subprocesses.
export PATH="$HOME:${RCLONE_DIR:-}:$PATH"

# --- rclone config from B2 app key (so content sync can reach B2) -----------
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

# --- rclone config from secondary remote (e.g. mega.io) (so bootstrap can
# reach a fallback store). Uses CONTENT_SECONDARY_REMOTE, CONTENT_SECONDARY_USER,
# and CONTENT_SECONDARY_PASS if a secondary remote is configured.
if [ -n "${CONTENT_SECONDARY_REMOTE:-}" ]; then
  # Determine user/pass: fall back to env vars, or use the stored Mega credentials
  SEC_USER="${CONTENT_SECONDARY_USER:-}"
  SEC_PASS="${CONTENT_SECONDARY_PASS:-}"
  # If not set via env, read from OpenCode config directory (Mega credentials)
  if [ -z "$SEC_USER" ] || [ -z "$SEC_PASS" ]; then
    M_EMAIL="$(cat /data/home/.config/opencode/.mega_email 2>/dev/null || echo '')"
    M_PASS="$(cat /data/home/.config/opencode/.mega_password 2>/dev/null || echo '')"
    if [ -n "$M_EMAIL" ] && [ -n "$M_PASS" ]; then
      SEC_USER="$M_EMAIL"
      # rclone obscures the password, but we can use raw if obscure not available
      SEC_PASS="$M_PASS"
    fi
  fi
  if [ -n "$SEC_USER" ] && [ -n "$SEC_PASS" ]; then
    RCLONE_OBSURED="$(rclone obscure "$SEC_PASS" 2>/dev/null || echo '')"
    # If obscure failed or is same as input, use raw pass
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
  # Dropbox: OAuth token (from `rclone config create dropbox`)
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

echo "rclone: $(command -v rclone || echo MISSING) (version: $(rclone version 2>/dev/null | head -1 || echo 'not installed'))"
echo "RCLONE_CONFIG: ${RCLONE_CONFIG:-UNSET}"

# --- download pinned OpenCode binary (existing behavior) --------------------
if [ ! -x "$BIN_PATH" ]; then
  echo "startup: binary missing, downloading opencode v2.6.4" >> /data/startup.log 2>&1 || true
  mkdir -p "$BIN_DIR"
  curl -fsSL https://github.com/anomalyco/opencode/releases/download/v2.6.4/opencode-linux-x64.tar.gz -o "$BIN_DIR/opencode.tar.gz"
  tar -xzf "$BIN_DIR/opencode.tar.gz" -C "$BIN_DIR"
  BIN="$(find "$BIN_DIR" -name opencode -type f | head -n 1)"
  install -m 0755 "$BIN" "$BIN_PATH"
  rm -f "$BIN_DIR/opencode.tar.gz"
  echo "startup: binary installed at $BIN_PATH" >> /data/startup.log 2>&1 || true
else
  echo "startup: binary already present at $BIN_PATH" >> /data/startup.log 2>&1 || true
fi

echo "startup: binary version:" >> /data/startup.log 2>&1 || true
"$BIN_PATH" --version >> /data/startup.log 2>&1 || true

# --- session dirs (volume may be empty on first boot) -----------------------
mkdir -p /data/opencode /data/config/opencode

# --- content sync (opt-in; never blocks serve) ------------------------------
CONTENT_ACTIVE=0
if [ -n "${CONTENT_KEY_B64:-}" ] && [ -n "${CONTENT_B2_REMOTE:-}" ]; then
  CONTENT_ACTIVE=1
fi

WATCH_PID=""
if [ "$CONTENT_ACTIVE" = 1 ]; then
  echo "startup: content sync active (key+remotes configured)" >> /data/startup.log 2>&1 || true
  echo "startup: initiating bootstrap_sync()"

  bootstrap_sync() {
    node bin/content-sync.mjs bootstrap \
      --store "$STORE" \
      --root home="$CONTENT_HOME_ROOT" --root tmp="$CONTENT_TMP_ROOT" \
      --key-env CONTENT_KEY_B64 \
      --b2-remote "${CONTENT_B2_REMOTE:-}" --b2-path coord-content/store \
      --secondary-remotes "${CONTENT_SECONDARY_REMOTES:-}" --secondary-path "${CONTENT_SECONDARY_PATH:-}" \
      --no-git --skip-if-ready 2>&1 | tee -a "$LOG_DIR/content-sync.log"
  }

  if bootstrap_sync; then
    echo "bootstrap: content ready from remote" >> "$LOG_DIR/content-sync.log" 2>&1 || true
    node bin/content-sync.mjs watch \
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
      node bin/content-sync.mjs sync \
        --store "$STORE" \
        --root home="$CONTENT_HOME_ROOT" --root tmp="$CONTENT_TMP_ROOT" \
        --key-env CONTENT_KEY_B64 \
        --b2-remote "${CONTENT_B2_REMOTE:-}" --b2-path coord-content/store \
        --secondary-remotes "${CONTENT_SECONDARY_REMOTES:-}" --secondary-path "${CONTENT_SECONDARY_PATH:-}" \
  
        --no-git >> "$LOG_DIR/content-sync.log" 2>&1 || true
      node bin/content-sync.mjs watch \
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
        node bin/content-sync.mjs watch \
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
  echo "startup: CONTENT_KEY_B64 or remotes unset; content sync disabled" >> /data/startup.log 2>&1 || true
fi

echo "startup: starting serve on port $PORT" >> /data/startup.log 2>&1 || true

# Serve in foreground (binds $PORT for Railway health checks). The content
# watcher runs in the background; it is cleaned up when serve exits.
trap 'if [ -n "${WATCH_PID:-}" ]; then kill "$WATCH_PID" 2>/dev/null || true; wait "$WATCH_PID" 2>/dev/null || true; fi' EXIT

# Ensure serve reads ready.json from the SAME store dir the bootstrap wrote to.
export CONTENT_STORE_DIR="$STORE"

exec node bin/remote-coordinator.mjs serve \
  --binary "$BIN_PATH" \
  --origin-auth-token-env COORD_INGRESS_TOKEN \
  --ingress-port "$PORT" \
  --daemon-password-env OPENCODE_SERVER_PASSWORD
