#!/usr/bin/env bash
# Railway free-tier start command for the OpenCode Remote Coordinator.
#
# Runs TWO loopback-only processes in one service:
#   1. peer-node       — authenticated object store for session snapshots
#      (binds 127.0.0.1:4199 by design; never public)
#   2. serve           — pinned OpenCode daemon behind the authenticated
#      ingress, with session-data boot + periodic + final snapshots to the peer
#
# All secrets come from Railway dashboard service variables (never committed).
# The Worker /peer/* route proxies to this service's ingress /peer/* which
# forwards to the loopback peer node (peerUpstreamPort = 4199).
#
# Owner steps: attach the 500 MB Railway volume (dashboard), mount it at
# /data only (single volume, single mount path on Free plan). Both session
# data and config live under /data so they persist across restarts.
# Set the env vars below, then set this as the service Start Command.
# See PROGRESS.md "Owner redeploy steps".

set -euo pipefail

PEER_PORT="${PEER_PORT:-4199}"
PEER_DIR="${PEER_DIR:-/data/peer}"

# This service owns its peer node. Its own snapshots/restores must use the
# private loopback listener directly, never the public Worker/ingress URL.
export COORD_SESSION_PEER_URL="http://127.0.0.1:${PEER_PORT}"

# 1) Authenticated peer node (loopback only). Restart if it exits.
node bin/remote-coordinator.mjs peer-node \
  --dir "$PEER_DIR" \
  --peer-token-env PEER_TOKEN \
  --port "$PEER_PORT" &
PEER_PID=$!

# Do not let session boot/snapshot race the peer listener startup.
PEER_READY=0
for _ in $(seq 1 30); do
  if node -e 'fetch(process.argv[1]).then((r) => process.exit(r.status === 200 ? 0 : 1)).catch(() => process.exit(1))' \
    "http://127.0.0.1:${PEER_PORT}/livez"; then
    PEER_READY=1
    break
  fi
  sleep 1
done
if [[ "$PEER_READY" != "1" ]]; then
  echo "peer-node failed to become ready on loopback" >&2
  kill "$PEER_PID" 2>/dev/null || true
  wait "$PEER_PID" 2>/dev/null || true
  exit 1
fi

# 2) Session-enabled serve: boot-restore from peer, then daemon + ingress,
#    periodic + final encrypted session snapshots to the peer.
node bin/remote-coordinator.mjs serve \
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
  --allow-session-bootstrap &

SERVE_PID=$!

# Wait for either; if one exits, shut down the other.
wait -n $PEER_PID $SERVE_PID
STATUS=$?
kill $PEER_PID $SERVE_PID 2>/dev/null || true
wait $PEER_PID $SERVE_PID 2>/dev/null || true
exit $STATUS
