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
CONTENT_STORE="${CONTENT_STORE_DIR:-/data/.content-sync/store}"
CONTENT_B2_REMOTE="${CONTENT_B2_REMOTE:-b2:}"
CONTENT_PROTON_REMOTE="${CONTENT_PROTON_REMOTE:-protondrive:}"

# Peer-node requires its object-store root to be owner-only (mode 0700).
# Railway mounts volumes world-readable by default; enforce 0700 here so the
# peer node refuses to start with loose perms instead of crashing mid-boot.
mkdir -p "$PEER_DIR"
chmod 700 "$PEER_DIR"

echo "startup: step1 peer_node_start" >> /data/startup.log 2>&1 || true

# 1) Authenticated peer node (loopback only). Restart if it exits.
node bin/remote-coordinator.mjs peer-node \
  --dir "$PEER_DIR" \
  --peer-token-env PEER_TOKEN \
  --port "$PEER_PORT" &
PEER_PID=$!

# Wait for the peer node to be ready before starting serve. Without this,
# serve may try to connect before the peer is up and fail boot-restore.
PEER_READY=0
for _ in $(seq 1 60); do
  # Node's fetch is used instead of curl: some Railway runtime images do not
  # ship curl, and a missing binary would make every readiness probe fail.
  if node -e "fetch('http://127.0.0.1:${PEER_PORT}/livez').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))" 2>/dev/null; then
    PEER_READY=1
    break
  fi
  sleep 1
done
if [ "$PEER_READY" -ne 1 ]; then
  echo "peer node did not become ready; aborting" >&2
  kill $PEER_PID 2>/dev/null || true
  wait $PEER_PID 2>/dev/null || true
  exit 1
fi

echo "startup: step2 peer_ready" >> /data/startup.log 2>&1 || true

# Content bootstrap: restore OpenCode app content from B2 (primary) or
# Proton (fallback) into /data before serve starts. Fail-closed: if both
# stores are unavailable we still boot so the peer/session path works, but
# /readyz stays 503 until a sync succeeds. Runs once per start; the watcher
# below keeps content fresh afterward.
if [ -n "$CONTENT_KEY_B64" ]; then
  mkdir -p "$CONTENT_STORE"
  echo "bootstrap: content store from B2 -> Proton"
  node bin/content-sync.mjs bootstrap \
    --store "$CONTENT_STORE" \
    --b2-remote "$CONTENT_B2_REMOTE" --b2-path coord-content/store \
    --proton-remote "$CONTENT_PROTON_REMOTE" --proton-path coord-content/store \
    --root home=/data/home --root tmp=/data/tmp/opencode \
    --no-git --skip-if-ready || { echo "bootstrap failed: $?" >&2; echo "bootstrap: no previous content yet (first boot or all stores down)" >&2; }
else
  echo "bootstrap: CONTENT_KEY_B64 unset; skipping content bootstrap"
fi

# Ensure session directories exist (volume may be empty on first boot).
mkdir -p /data/opencode /data/config/opencode

# Write a startup marker so we can tell how far the script got.
echo "startup: step3 before_serve" >> /data/startup.log 2>&1 || true

# 2) Session-enabled serve: boot-restore from peer, then daemon + ingress,
#    periodic + final encrypted session snapshots to the peer.
# Serve runs in the foreground (it binds $PORT for Railway health checks);
# the peer node runs in the background. When serve exits, clean up the peer.

# Content-sync watcher loop: on change (~10-30s debounce) it snapshots the DB
# consistently (VACUUM INTO), uploads changed encrypted chunks to B2 + Proton,
# verify-read-backs, updates manifests, prunes old blobs (latest + 1), and git
# push code/config. Runs on Railway as the transient active writer (destructive
# rclone sync). Standby nodes render/watch via non-destructive copy only.
CONTENT_WATCH_PID=""
if [ -n "$CONTENT_KEY_B64" ]; then
  mkdir -p /data/logs
  node bin/content-sync.mjs watch \
    --store "$CONTENT_STORE" \
    --b2-remote "$CONTENT_B2_REMOTE" --b2-path coord-content/store \
    --proton-remote "$CONTENT_PROTON_REMOTE" --proton-path coord-content/store \
    --root home=/data/home --root tmp=/data/tmp/opencode \
    --no-git --allow-local \
    --debounce-ms 20000 --interval-ms 10000 --retry-every-ms 60000 \
    >> /data/logs/content-sync.log 2>&1 &
  CONTENT_WATCH_PID=$!
else
  echo "watch: CONTENT_KEY_B64 unset; skipping content-sync watcher"
fi

echo "startup: step4 starting_serve" >> /data/startup.log 2>&1 || true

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
  --allow-session-bootstrap \
  >> /data/logs/serve.log 2>&1

SERVE_EXIT=$?
echo "startup: serve_exited code=$SERVE_EXIT" >> /data/startup.log 2>&1 || true

# Serve has exited; shut down the background peer node and content watcher.
kill $PEER_PID 2>/dev/null || true
wait $PEER_PID 2>/dev/null || true
if [ -n "$CONTENT_WATCH_PID" ]; then
  kill $CONTENT_WATCH_PID 2>/dev/null || true
  wait $CONTENT_WATCH_PID 2>/dev/null || true
fi

exit $SERVE_EXIT
