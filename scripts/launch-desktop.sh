#!/bin/sh
set -eu
if [ -x /opt/gwrap/gwrap ]; then
  exec /opt/gwrap/gwrap --ozone-platform=x11 "$@"
fi
SCRIPT_DIR=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
REPO_DIR=$(CDPATH= cd -- "$SCRIPT_DIR/.." && pwd)
if [ ! -x "$REPO_DIR/node_modules/electron/dist/electron" ] || [ ! -f "$REPO_DIR/build/main/bootstrap.js" ]; then
  MESSAGE="gwrap is not installed. Run npm ci and npm run install:desktop in $REPO_DIR."
  if command -v zenity >/dev/null 2>&1; then zenity --error --text="$MESSAGE"; else echo "$MESSAGE" >&2; fi
  exit 1
fi
exec "$REPO_DIR/node_modules/electron/dist/electron" "$REPO_DIR" --ozone-platform=x11 "$@"
