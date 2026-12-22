#!/usr/bin/env bash
# Railway free-tier start command for the OpenCode Remote Coordinator.
# Minimal version: serve only, no peer node, no content-sync.
# Used to isolate whether serve binds to PORT correctly.

set -euo pipefail

mkdir -p /data/opencode /data/config/opencode

echo "startup: minimal_serve PORT=${PORT:-8080}" >> /data/startup.log 2>&1 || true

exec node bin/remote-coordinator.mjs serve \
  --binary ./.runtime/opencode-bin \
  --origin-auth-token-env COORD_INGRESS_TOKEN \
  --ingress-port "${PORT:-8080}" \
  --daemon-password-env OPENCODE_SERVER_PASSWORD \
  --session-data-dir /data/opencode \
  --session-config-dir /data/config/opencode \
  --session-key-env COORD_SESSION_KEY_B64 \
  --session-peer-url-env COORD_SESSION_PEER_URL \
  --session-peer-token-env COORD_SESSION_PEER_TOKEN \
  --session-peer-id "${COORD_SESSION_PEER_ID:-peer-node-1}" \
  --session-peer-port 4199 \
  --session-snapshot-every-ms 300000 \
  --allow-session-bootstrap
