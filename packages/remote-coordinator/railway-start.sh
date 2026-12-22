#!/usr/bin/env bash
# Railway free-tier start command for the OpenCode Remote Coordinator.
# Minimal test: serve WITHOUT session features to isolate whether
# restoreSessionFromPeer() or the daemon is causing the hang/crash.

set -euo pipefail

mkdir -p /data/opencode /data/config/opencode

echo "startup: minimal_serve_no_session PORT=8080" >> /data/startup.log 2>&1 || true

exec node bin/remote-coordinator.mjs serve \
  --binary ./.runtime/opencode-bin \
  --origin-auth-token-env COORD_INGRESS_TOKEN \
  --ingress-port 8080 \
  --daemon-password-env OPENCODE_SERVER_PASSWORD
