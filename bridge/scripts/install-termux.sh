#!/data/data/com.termux/files/usr/bin/sh
set -eu
umask 077

RELEASE_COMMIT="eb9363129a7bc85249102ee9bfda7b53610baa34"
ARCHIVE_URL="https://github.com/XuQ-Official-Organization/OpenCode/archive/${RELEASE_COMMIT}.tar.gz"

if [ -z "${HOME:-}" ]; then
  printf '%s\n' "BLOCKED: HOME is not set."
  exit 2
fi
if ! command -v node >/dev/null 2>&1; then
  printf '%s\n' "BLOCKED: Node.js 20+ is required. This installer will not install or upgrade packages."
  exit 10
fi
NODE_MAJOR=$(node -p 'Number(process.versions.node.split(".")[0])')
if [ "$NODE_MAJOR" -lt 20 ]; then
  printf 'BLOCKED: Node.js 20+ required; found %s. No runtime was changed.\n' "$(node --version)"
  exit 10
fi
for tool in curl tar mktemp cp mkdir chmod git rm; do
  if ! command -v "$tool" >/dev/null 2>&1; then
    printf 'BLOCKED: required command not found: %s\n' "$tool"
    exit 11
  fi
done

DEST="$HOME/.local/share/auxqent-bridge"
PARENT="$HOME/.local/share"
if [ -e "$DEST" ] || [ -L "$DEST" ]; then
  printf 'BLOCKED: %s already exists. The installer will not overwrite it.\n' "$DEST"
  exit 12
fi

TMP_ROOT=$(mktemp -d "${TMPDIR:-/tmp}/auxqent-bridge.XXXXXX")
cleanup() {
  rm -rf "$TMP_ROOT"
}
trap cleanup EXIT HUP INT TERM

printf '%s\n' "Downloading pinned bridge source..."
curl -fsSL --proto '=https' --tlsv1.2 -o "$TMP_ROOT/source.tar.gz" "$ARCHIVE_URL"
tar -xzf "$TMP_ROOT/source.tar.gz" -C "$TMP_ROOT"

set -- "$TMP_ROOT"/OpenCode-*
SOURCE_ROOT=$1
if [ ! -d "$SOURCE_ROOT/bridge" ] || [ ! -f "$SOURCE_ROOT/bridge/package.json" ]; then
  printf '%s\n' "BLOCKED: downloaded archive did not contain the expected bridge package."
  exit 13
fi

mkdir -p "$PARENT"
cp -R "$SOURCE_ROOT/bridge" "$DEST"
chmod -R go-rwx "$DEST"

printf '%s\n' "Running the bridge's offline automated test suite..."
if ! (cd "$DEST" && node --test && node --check src/cli.mjs && sh -n scripts/termux-preflight.sh && sh -n scripts/install-termux.sh && sh -n scripts/uninstall-termux.sh); then
  printf '%s\n' "Installation verification failed. Removing only the newly created bridge directory."
  rm -rf "$DEST"
  exit 14
fi

# The installed package must not retain a stale self-updating bootstrap script.
rm -f "$DEST/scripts/install-termux.sh"

printf 'Installed to: %s\n' "$DEST"
printf '%s\n' "No packages were installed or upgraded. OpenCode settings were not changed."
printf '%s\n' "Running read-only Termux/OpenCode preflight..."
set +e
sh "$DEST/scripts/termux-preflight.sh"
PREFLIGHT_RESULT=$?
set -e
printf 'Install complete. Preflight exit code: %s\n' "$PREFLIGHT_RESULT"
printf '%s\n' "The bridge is installed. Polling and queueing remain disabled until explicit guided consent."

if [ -r /dev/tty ] && [ -w /dev/tty ]; then
  printf '%s' "Start the guided one-time connection now? [y/N] " > /dev/tty
  IFS= read -r START_CONNECT < /dev/tty || START_CONNECT=""
  case "$START_CONNECT" in
    y|Y|yes|YES)
      if node "$DEST/src/cli.mjs" connect < /dev/tty; then
        printf '%s\n' "Guided connection completed."
      else
        printf '%s\n' "Installation succeeded; guided connection is incomplete. You can retry with:"
        printf '%s\n' "node $DEST/src/cli.mjs connect"
      fi
      ;;
    *)
      printf '%s\n' "To connect later, run:"
      printf '%s\n' "node $DEST/src/cli.mjs connect"
      ;;
  esac
else
  printf '%s\n' "No interactive terminal detected. To connect later, run:"
  printf '%s\n' "node $DEST/src/cli.mjs connect"
fi
