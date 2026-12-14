#!/data/data/com.termux/files/usr/bin/sh
set -eu

SCRIPT_DIR=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
BRIDGE_ROOT=$(dirname "$SCRIPT_DIR")

printf '%s\n' "AûXQént Termux Bridge — read-only preflight"
printf 'Platform: %s\n' "$(uname -s 2>/dev/null || printf unknown)"
printf 'Architecture: %s\n' "$(uname -m 2>/dev/null || printf unknown)"

case "${PREFIX:-}" in
  /data/data/com.termux/files/usr|/data/user/0/com.termux/files/usr)
    printf '%s\n' "Environment: Termux detected"
    ;;
  *)
    printf '%s\n' "Environment: Termux not confirmed (continuing with generic POSIX checks)"
    ;;
esac

if ! command -v node >/dev/null 2>&1; then
  printf '%s\n' "BLOCKED: Node.js is not installed or not on PATH. No packages were installed."
  exit 10
fi

NODE_MAJOR=$(node -p 'Number(process.versions.node.split(".")[0])')
NODE_VERSION=$(node --version)
printf 'Node.js: %s\n' "$NODE_VERSION"
if [ "$NODE_MAJOR" -lt 20 ]; then
  printf '%s\n' "BLOCKED: Node.js 20 or newer is required. No runtime was changed."
  exit 10
fi

if command -v npm >/dev/null 2>&1; then
  printf 'npm: %s\n' "$(npm --version)"
else
  printf '%s\n' "npm: not installed (not required for the dependency-free bridge runtime)"
fi

if command -v git >/dev/null 2>&1; then
  printf 'Git: %s\n' "$(git --version)"
else
  printf '%s\n' "Git: not found on PATH (workspace origin verification will be blocked)"
fi

if command -v opencode >/dev/null 2>&1; then
  printf 'OpenCode CLI: %s\n' "$(opencode --version 2>/dev/null | head -n 1 || printf 'version unavailable')"
else
  printf '%s\n' "OpenCode CLI: not found on PATH (the server endpoint will still be checked)"
fi

printf '%s\n' "Checking only GET /api/info; no sessions or tasks will be created."
set +e
node "$BRIDGE_ROOT/src/doctor.mjs"
RESULT=$?
set -e

case "$RESULT" in
  0) printf '%s\n' "PREFLIGHT: compatible OpenCode V2 endpoint detected";;
  1) printf '%s\n' "PREFLIGHT: server unavailable or authentication is required";;
  2) printf '%s\n' "PREFLIGHT: endpoint configuration is invalid or unsafe";;
  3) printf '%s\n' "PREFLIGHT: server responded but is not confirmed as OpenCode V2";;
  *) printf '%s\n' "PREFLIGHT: diagnostic failed with exit code $RESULT";;
esac
exit "$RESULT"
