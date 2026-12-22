#!/usr/bin/env bash
# Railway free-tier start command for the OpenCode Remote Coordinator.
# Downloads the pinned OpenCode binary (not in git) then starts serve.
# Health probe fix: any daemon HTTP response = ready (auth enforced by ingress).
set -euo pipefail

PORT="${PORT:-8080}"
BIN_DIR=".runtime"
BIN_PATH="$BIN_DIR/opencode-bin"

echo "startup: PORT=$PORT PWD=$(pwd) HOME=${HOME:-unset}" >> /data/startup.log 2>&1 || true

# Download the pinned OpenCode v2.6.4 linux-x64 binary if not already present.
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

# Ensure session dirs exist (volume may be empty on first boot).
mkdir -p /data/opencode /data/config/opencode

echo "startup: launching serve on port $PORT" >> /data/startup.log 2>&1 || true
exec node bin/remote-coordinator.mjs serve \
  --binary "$BIN_PATH" \
  --origin-auth-token-env COORD_INGRESS_TOKEN \
  --ingress-port "$PORT" \
  --daemon-password-env OPENCODE_SERVER_PASSWORD
