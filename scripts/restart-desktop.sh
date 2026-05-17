#!/bin/sh
set -eu

SCRIPT_DIR=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
REPO_DIR=$(CDPATH= cd -- "$SCRIPT_DIR/.." && pwd)
ELECTRON_PATTERN="$REPO_DIR/node_modules/electron/dist/electron \\."

if [ ! -f "$REPO_DIR/build/main/bootstrap.js" ]; then
  (cd "$REPO_DIR" && npm run compile)
fi

if command -v pgrep >/dev/null 2>&1; then
  PIDS=$(pgrep -f "$ELECTRON_PATTERN" || true)
  if [ -n "$PIDS" ]; then
    echo "$PIDS" | xargs kill -TERM
    sleep 1
  fi
fi

cd "$REPO_DIR"
exec npm start
