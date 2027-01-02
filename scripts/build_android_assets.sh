#!/usr/bin/env bash
# Builds the Vite web bundle with relative asset paths (VITE_BASE_PATH=./)
# and copies the output cleanly into app/src/main/assets/dist for the Android WebView shell.
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DIST_DIR="$ROOT_DIR/dist"
ASSET_TARGET="$ROOT_DIR/app/src/main/assets/dist"

echo "[android-assets] Building Vite bundle with VITE_BASE_PATH=./ ..."
(
  cd "$ROOT_DIR"
  VITE_BASE_PATH=./ npm run build
)

if [[ ! -f "$DIST_DIR/index.html" ]]; then
  echo "ERROR: Expected built entry point missing at $DIST_DIR/index.html" >&2
  exit 1
fi

rm -rf "$ASSET_TARGET"
mkdir -p "$ASSET_TARGET"
cp -R "$DIST_DIR/." "$ASSET_TARGET/"

echo "[android-assets] Synced Vite bundle -> $ASSET_TARGET"
