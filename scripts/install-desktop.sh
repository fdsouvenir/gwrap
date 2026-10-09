#!/bin/sh
set -eu
SCRIPT_DIR=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
REPO_DIR=$(CDPATH= cd -- "$SCRIPT_DIR/.." && pwd)
cd "$REPO_DIR"
VERSION=$(node -p 'require("./package.json").version')
ARCH=$(dpkg --print-architecture)
PACKAGE="$REPO_DIR/dist/gwrap_${VERSION}_${ARCH}.deb"
[ -f "$PACKAGE" ] || { echo "Build the Debian package first with npm run build" >&2; exit 1; }
sudo dpkg -i "$PACKAGE"
# The package installer configures its sandbox and Ubuntu AppArmor profile.
DESKTOP_DIR="${XDG_DATA_HOME:-$HOME/.local/share}/applications"
mkdir -p "$DESKTOP_DIR"
if [ -f "$DESKTOP_DIR/gwrap.desktop" ]; then
  cp -p "$DESKTOP_DIR/gwrap.desktop" "$DESKTOP_DIR/gwrap.desktop.backup-$(date +%s)"
fi
cp /usr/share/applications/gwrap.desktop "$DESKTOP_DIR/gwrap.desktop"
if command -v update-desktop-database >/dev/null 2>&1; then update-desktop-database "$DESKTOP_DIR"; fi
