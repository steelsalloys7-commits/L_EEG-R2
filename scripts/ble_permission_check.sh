#!/usr/bin/env bash
# Inspects declared permissions and BLE compatibility flags on the installed L_EEG-R2 package.
set -euo pipefail

APP_PKG="com.steelsalloys.leeg"

if ! command -v adb >/dev/null 2>&1; then
  echo "ERROR: adb not found on PATH." >&2
  exit 1
fi

adb wait-for-device

SDK_LEVEL="$(adb shell getprop ro.build.version.sdk | tr -d '\r')"
echo "[ble_permission_check] Device API level: $SDK_LEVEL"

DUMP="$(adb shell dumpsys package "$APP_PKG" | tr -d '\r')"
if [[ -z "$DUMP" ]] || ! echo "$DUMP" | grep -q "Package \[$APP_PKG\]"; then
  echo "ERROR: Package $APP_PKG is not installed on the target device/emulator." >&2
  exit 1
fi

echo "[ble_permission_check] Checking declared permissions for $APP_PKG..."
has_perm() {
  local perm="$1"
  echo "$DUMP" | grep -Eq "^[[:space:]]*${perm}(:|[[:space:]]|$)"
}

if ! has_perm "android.permission.INTERNET"; then
  echo "ERROR: Missing android.permission.INTERNET declaration." >&2
  exit 1
fi

if (( SDK_LEVEL >= 31 )); then
  for perm in android.permission.BLUETOOTH_SCAN android.permission.BLUETOOTH_CONNECT; do
    if has_perm "$perm"; then
      echo "  PASS: $perm declared (API 31+ runtime permission)"
    else
      echo "  ERROR: Missing $perm declaration for API 31+" >&2
      exit 1
    fi
  done
else
  for perm in android.permission.BLUETOOTH android.permission.BLUETOOTH_ADMIN android.permission.ACCESS_FINE_LOCATION; do
    if has_perm "$perm"; then
      echo "  PASS: $perm declared (API <= 30 legacy BLE permission)"
    else
      echo "  ERROR: Missing $perm declaration for API <= 30" >&2
      exit 1
    fi
  done
fi

echo "[ble_permission_check] OK"
