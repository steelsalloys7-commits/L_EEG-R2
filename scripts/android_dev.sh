#!/usr/bin/env bash
# Native Android build, unit-test, SHA-256 sealing, and emulator install helper for L_EEG-R2 (:app).
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
APP_PKG="com.steelsalloys.leeg"
APK_DIR="$ROOT_DIR/app/build/outputs/apk/offline/debug"
SHA_FILE="$APK_DIR/SHA256SUMS"

run_gradle() {
  if [[ -f "$ROOT_DIR/gradle/wrapper/gradle-wrapper.jar" ]]; then
    "$ROOT_DIR/gradlew" "$@"
  elif command -v gradle >/dev/null 2>&1; then
    gradle -p "$ROOT_DIR" "$@"
  else
    echo "ERROR: Neither gradle/wrapper/gradle-wrapper.jar nor system 'gradle' found." >&2
    exit 1
  fi
}

cmd_build() {
  echo "[android_dev] Building :app offline debug APK..."
  run_gradle :app:assembleOfflineDebug
}

cmd_test() {
  echo "[android_dev] Running :app offline debug unit tests..."
  run_gradle :app:testOfflineDebugUnitTest
}

cmd_sha256() {
  echo "[android_dev] Computing and verifying SHA-256 digests for offline debug APK..."
  if [[ ! -d "$APK_DIR" ]]; then
    echo "ERROR: APK output directory not found: $APK_DIR" >&2
    exit 1
  fi
  shopt -s nullglob
  local apks=("$APK_DIR"/*.apk)
  shopt -u nullglob
  if [[ ${#apks[@]} -eq 0 ]]; then
    echo "ERROR: No .apk files found in $APK_DIR" >&2
    exit 1
  fi
  (
    cd "$APK_DIR"
    sha256sum *.apk > SHA256SUMS
    sha256sum -c SHA256SUMS
  )
  echo "[android_dev] Verified digests written to $SHA_FILE"
}

cmd_install() {
  echo "[android_dev] Installing offline debug APK via adb..."
  if ! command -v adb >/dev/null 2>&1; then
    echo "ERROR: adb not found on PATH." >&2
    exit 1
  fi
  adb wait-for-device
  shopt -s nullglob
  local apks=("$APK_DIR"/*.apk)
  shopt -u nullglob
  if [[ ${#apks[@]} -eq 0 ]]; then
    echo "ERROR: No .apk files found in $APK_DIR. Run 'scripts/android_dev.sh build' first." >&2
    exit 1
  fi
  adb install -r "${apks[0]}"
  adb shell am start -n "$APP_PKG/.MainActivity"
  echo "[android_dev] Installed and launched $APP_PKG/.MainActivity"
}

main() {
  local action="${1:-all}"
  case "$action" in
    all)
      cmd_test
      cmd_build
      cmd_sha256
      ;;
    build) cmd_build ;;
    test) cmd_test ;;
    sha256) cmd_sha256 ;;
    install) cmd_install ;;
    *)
      echo "Usage: $0 {all|build|test|sha256|install}" >&2
      exit 2
      ;;
  esac
}

main "$@"
