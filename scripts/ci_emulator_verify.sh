#!/usr/bin/env bash
set -euo pipefail

echo "[android-ci] Waiting for Android boot completion..."
adb wait-for-device

boot_ok=0
for _ in $(seq 1 60); do
  if [ "$(adb shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')" = "1" ]; then
    boot_ok=1
    break
  fi
  sleep 2
done

if [ "$boot_ok" -ne 1 ]; then
  echo "ERROR: Emulator did not finish booting within 120s." >&2
  exit 1
fi

echo "[android-ci] Booted API $(adb shell getprop ro.build.version.sdk | tr -d '\r')"
scripts/android_dev.sh install
scripts/ble_permission_check.sh
scripts/android_dev.sh assist-check
