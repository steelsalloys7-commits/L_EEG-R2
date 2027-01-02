#!/usr/bin/env bash
# Native Android build (debug/release across offline, lan, online flavors), unit-test,
# Android Lint, SHA-256 sealing, and emulator install/ACTION_ASSIST check helper for L_EEG-R2 (:app).
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
APP_PKG="com.steelsalloys.leeg"
APK_ROOT="$ROOT_DIR/app/build/outputs/apk"
OFFLINE_DEBUG_DIR="$APK_ROOT/offline/debug"

ensure_web_deps() {
  # Gradle's buildWebAssets task runs `npm run build`, which needs node_modules.
  if [[ ! -d "$ROOT_DIR/node_modules" ]]; then
    echo "[android_dev] node_modules missing; running npm ci..."
    (cd "$ROOT_DIR" && npm ci --no-audit --no-fund)
  fi
}

run_gradle() {
  ensure_web_deps
  if [[ -f "$ROOT_DIR/gradle/wrapper/gradle-wrapper.jar" ]]; then
    "$ROOT_DIR/gradlew" --no-daemon "$@"
  elif command -v gradle >/dev/null 2>&1; then
    gradle -p "$ROOT_DIR" --no-daemon "$@"
  else
    echo "ERROR: Neither gradle/wrapper/gradle-wrapper.jar nor system 'gradle' found." >&2
    exit 1
  fi
}

capitalize() {
  local s="$1"
  echo "$(tr '[:lower:]' '[:upper:]' <<< "${s:0:1}")${s:1}"
}

resolve_flavors() {
  local sel="${1:-offline}"
  case "$sel" in
    all) echo "offline lan online" ;;
    offline|lan|online) echo "$sel" ;;
    *)
      echo "ERROR: Unknown flavor '$sel'. Expected one of: offline, lan, online, all." >&2
      exit 2
      ;;
  esac
}

cmd_build() {
  local flavor_arg="${1:-offline}"
  local tasks=()
  for fl in $(resolve_flavors "$flavor_arg"); do
    tasks+=(":app:assemble$(capitalize "$fl")Debug")
  done
  echo "[android_dev] Building debug APK(s): ${tasks[*]}"
  run_gradle "${tasks[@]}"
}

cmd_release() {
  local flavor_arg="${1:-all}"
  local tasks=()
  for fl in $(resolve_flavors "$flavor_arg"); do
    tasks+=(":app:assemble$(capitalize "$fl")Release")
  done
  echo "[android_dev] Building release APK(s): ${tasks[*]}"
  run_gradle "${tasks[@]}"
}

cmd_test() {
  local flavor_arg="${1:-offline}"
  local tasks=()
  for fl in $(resolve_flavors "$flavor_arg"); do
    tasks+=(":app:test$(capitalize "$fl")DebugUnitTest")
  done
  echo "[android_dev] Running unit test(s): ${tasks[*]}"
  run_gradle "${tasks[@]}"
}

cmd_lint() {
  local flavor_arg="${1:-offline}"
  local tasks=()
  local fl
  for fl in $(resolve_flavors "$flavor_arg"); do
    tasks+=(":app:lint$(capitalize "$fl")Debug")
  done
  echo "[android_dev] Running Android Lint task(s): ${tasks[*]}"
  run_gradle "${tasks[@]}"
}

cmd_sha256() {
  echo "[android_dev] Computing and verifying SHA-256 digests for all built APKs..."
  if [[ ! -d "$APK_ROOT" ]]; then
    echo "ERROR: APK output root not found: $APK_ROOT" >&2
    exit 1
  fi
  local found=0
  local dir
  while IFS= read -r dir; do
    shopt -s nullglob
    local apks=("$dir"/*.apk)
    shopt -u nullglob
    if [[ ${#apks[@]} -gt 0 ]]; then
      found=1
      (
        cd "$dir"
        sha256sum *.apk > SHA256SUMS
        sha256sum -c SHA256SUMS
      )
      echo "[android_dev] Verified: $dir/SHA256SUMS"
    fi
  done < <(find "$APK_ROOT" -mindepth 2 -maxdepth 2 -type d | sort)

  if [[ "$found" -eq 0 ]]; then
    echo "ERROR: No .apk files found under $APK_ROOT" >&2
    exit 1
  fi
}

cmd_install() {
  echo "[android_dev] Installing offline debug APK via adb..."
  if ! command -v adb >/dev/null 2>&1; then
    echo "ERROR: adb not found on PATH." >&2
    exit 1
  fi
  adb wait-for-device
  shopt -s nullglob
  local apks=("$OFFLINE_DEBUG_DIR"/*.apk)
  shopt -u nullglob
  if [[ ${#apks[@]} -eq 0 ]]; then
    echo "ERROR: No .apk files found in $OFFLINE_DEBUG_DIR. Run 'scripts/android_dev.sh build' first." >&2
    exit 1
  fi
  if ! adb install -r -t "${apks[0]}"; then
    echo "[android_dev] Transient adb install failure — retrying once in 3s..."
    sleep 3
    adb wait-for-device
    adb install -r -t "${apks[0]}"
  fi
  adb shell am start -n "$APP_PKG/.MainActivity"
  echo "[android_dev] Installed and launched $APP_PKG/.MainActivity"
}

cmd_assist_check() {
  echo "[android_dev] Verifying ACTION_ASSIST intent resolution and launch..."
  if ! command -v adb >/dev/null 2>&1; then
    echo "ERROR: adb not found on PATH." >&2
    exit 1
  fi
  adb wait-for-device
  adb shell am start -W -a android.intent.action.ASSIST -n "$APP_PKG/.MainActivity"
  echo "[android_dev] ACTION_ASSIST launch OK"
}

main() {
  local action="${1:-all}"
  local flavor="${2:-offline}"
  case "$action" in
    all)
      cmd_test "$flavor"
      cmd_build "$flavor"
      cmd_sha256
      ;;
    build) cmd_build "$flavor" ;;
    release) cmd_release "$flavor" ;;
    test) cmd_test "$flavor" ;;
    lint) cmd_lint "$flavor" ;;
    sha256) cmd_sha256 ;;
    install) cmd_install ;;
    assist-check) cmd_assist_check ;;
    *)
      echo "Usage: $0 {all|build|release|test|lint|sha256|install|assist-check} [offline|lan|online|all]" >&2
      exit 2
      ;;
  esac
}

main "$@"
