#!/data/data/com.termux/files/usr/bin/sh
set -eu

if [ -z "${HOME:-}" ]; then
  printf '%s\n' "HOME is not set; refusing to continue."
  exit 2
fi

DEST="$HOME/.local/share/auxqent-bridge"
if [ ! -d "$DEST" ] || [ -L "$DEST" ]; then
  printf '%s\n' "Bridge directory not found or is not a real directory. Nothing was removed."
  exit 0
fi

printf 'This removes only the bridge directory: %s\n' "$DEST"
printf '%s' "Type REMOVE to confirm: "
IFS= read -r CONFIRM
if [ "$CONFIRM" != "REMOVE" ]; then
  printf '%s\n' "Cancelled. No files were removed."
  exit 0
fi

STATE_DIR="$HOME/.local/state/auxqent-bridge"
LOCK="$STATE_DIR/replay/replay-journal.lock"
if [ -e "$LOCK" ]; then
  if ! node --input-type=module - "$DEST/src/replay-journal.mjs" "$STATE_DIR/replay" 2>/dev/null <<'NODE'
import { pathToFileURL } from "node:url";
const modulePath = process.argv[2];
const replayDirectory = process.argv[3];
const { ReplayJournal } = await import(pathToFileURL(modulePath));
const journal = await ReplayJournal.open(replayDirectory);
await journal.close();
NODE
  then
    printf '%s\n' "Bridge poller is active or its journal cannot be safely recovered. Stop the foreground poller with Ctrl+C and retry."
    exit 3
  fi
fi

rm -rf "$DEST"
printf '%s\n' "Bridge files removed. Encrypted state is preserved. This does not revoke the GitHub App authorization; revoke that separately in GitHub Settings."
