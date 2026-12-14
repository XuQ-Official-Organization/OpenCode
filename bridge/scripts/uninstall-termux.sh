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

rm -rf "$DEST"
printf '%s\n' "Bridge files removed. This does not revoke the GitHub App authorization; revoke that separately in GitHub Settings."
