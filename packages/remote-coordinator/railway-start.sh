#!/usr/bin/env bash
# Railway free-tier start command for the OpenCode Remote Coordinator.
# Downloads the pinned OpenCode binary (not in git) then starts the serve
# command on Railway's $PORT. Minimal (no session/peer) to isolate issues.
set -euo pipefail

PORT="${PORT:-8080}"
BIN_DIR=".runtime"
BIN_PATH="$BIN_DIR/opencode-bin"
TAR_PATH="$BIN_DIR/opencode.tar.gz"
OPENARCH="$(uname -m)"

echo "startup: arch=$OPENARCH PORT=$PORT PWD=$(pwd)" >> /data/startup.log 2>&1 || true

# Download the pinned OpenCode v2.6.4 linux-x64 binary if not already present.
# (Not tracked in git; must be fetched at startup on Railway free tier.)
if [ ! -x "$BIN_PATH" ]; then
  echo "startup: binary missing, downloading opencode v2.6.4" >> /data/startup.log 2>&1 || true
  mkdir -p "$BIN_DIR"
  case "$OPENARCH" in
    x86_64) URL="https://github.com/anomalyco/opencode/releases/download/v2.6.4/opencode-linux-x64.tar.gz" ;;
    aarch64|arm64) URL="https://github.com/anomalyco/opencode/releases/download/v2.6.4/opencode-linux-arm64.tar.gz" ;;
    *) echo "startup: unsupported arch $OPENARCH" >&2; exit 1 ;;
  esac
  curl -fsSL "$URL" -o "$TAR_PATH"
  tar -xzf "$TAR_PATH" -C "$BIN_DIR"
  BIN="$(find "$BIN_DIR" -name opencode -type f | head -n 1)"
  install -m 0755 "$BIN" "$BIN_PATH"
  rm -f "$TAR_PATH"
  echo "startup: binary installed at $BIN_PATH" >> /data/startup.log 2>&1 || true
else
  echo "startup: binary already present at $BIN_PATH" >> /data/startup.log 2>&1 || true
fi

# Verify the binary reports the pinned version.
"$BIN_PATH" --version >> /data/startup.log 2>&1 || true

# Ensure session dirs exist.
mkdir -p /data/opencode /data/config/opencode

echo "startup: launching serve on port $PORT" >> /data/startup.log 2>&1 || true
exec node bin/remote-coordinator.mjs serve \
  --binary "$BIN_PATH" \
  --origin-auth-token-env COORD_INGRESS_TOKEN \
  --ingress-port "$PORT" \
  --daemon-password-env OPENCODE_SERVER_PASSWORD
