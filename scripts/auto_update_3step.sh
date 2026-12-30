#!/usr/bin/env bash
# Safe 3-step auto-update verifier for L_EEG-R2 (dry-run by default).
# Supports: --step 1|2|3, --qualifying-only, --remote, --remote-url, --branch,
#           --tag, --restart-server, --runtime, --no-push, --push,
#           --github-release, --stop-server.
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DIST_DIR="$ROOT_DIR/dist"
BUILD_DIR="$ROOT_DIR/build"
STATUS_FILE="$BUILD_DIR/auto-update-status.json"
MANIFEST_FILE="$DIST_DIR/release-manifest.json"
SHA_FILE="$DIST_DIR/SHA256SUMS.release"

STEP=""
STOP_SERVER="false"
QUALIFYING_ONLY="true"
BRANCH="main"
RELEASE_TAG=""
PUSH_MODE="no-push"
PUBLISH_RELEASE="false"
RUNTIME="bundle"
REMOTE="origin"
REMOTE_URL=""
RESTART_SERVER="false"

while [[ $# -gt 0 ]]; do
  case "$1" in
    --step)
      STEP="${2:-}"
      shift 2
      ;;
    --qualifying-only)
      QUALIFYING_ONLY="true"
      shift
      ;;
    --remote)
      REMOTE="${2:-origin}"
      shift 2
      ;;
    --remote-url)
      REMOTE_URL="${2:-}"
      shift 2
      ;;
    --branch)
      BRANCH="${2:-main}"
      shift 2
      ;;
    --tag)
      RELEASE_TAG="${2:-}"
      shift 2
      ;;
    --restart-server)
      RESTART_SERVER="true"
      shift
      ;;
    --runtime)
      RUNTIME="${2:-bundle}"
      shift 2
      ;;
    --no-push)
      PUSH_MODE="no-push"
      shift
      ;;
    --push)
      PUSH_MODE="push"
      shift
      ;;
    --github-release)
      PUBLISH_RELEASE="true"
      shift
      ;;
    --stop-server)
      STOP_SERVER="true"
      shift
      ;;
    *)
      echo "[auto_update_3step] Unknown option ignored: $1" >&2
      shift
      ;;
  esac
done

mkdir -p "$BUILD_DIR"

timestamp_utc() {
  date -u +"%Y-%m-%dT%H:%M:%SZ"
}

detect_git_sha() {
  if command -v git >/dev/null 2>&1 && git -C "$ROOT_DIR" rev-parse --is-inside-work-tree >/dev/null 2>&1; then
    git -C "$ROOT_DIR" rev-parse --short HEAD 2>/dev/null || echo "unknown"
  else
    echo "local-nogit"
  fi
}

write_status() {
  local phase="$1"
  local verdict="$2"
  local detail="$3"
  local ts
  local sha
  ts="$(timestamp_utc)"
  sha="$(detect_git_sha)"
  node -e '
    const fs = require("fs");
    const file = process.argv[1];
    let prev = {};
    try { prev = JSON.parse(fs.readFileSync(file, "utf8")); } catch {}
    const steps = prev.steps || {};
    steps[process.argv[2]] = {
      status: process.argv[3],
      detail: process.argv[4],
      updatedAt: process.argv[5],
    };
    const out = {
      schema: "L-EEG-3STEP-AUTO-UPDATE-STATUS-v2",
      mode: process.argv[6] === "push" ? "opt-in-push" : "dry-run-safe",
      branch: process.argv[7],
      remote: process.argv[8],
      runtime: process.argv[9],
      qualifyingOnly: process.argv[10] === "true",
      commitShortSha: process.argv[11],
      releaseTag: process.argv[12] || null,
      updatedAt: process.argv[5],
      steps,
    };
    fs.writeFileSync(file, JSON.stringify(out, null, 2) + "\n");
  ' "$STATUS_FILE" "$phase" "$verdict" "$detail" "$ts" "$PUSH_MODE" "$BRANCH" "$REMOTE" "$RUNTIME" "$QUALIFYING_ONLY" "$sha" "$RELEASE_TAG"
}

step_1() {
  echo "[auto_update_3step] Step [1/3] Snapshot & rules gate (dry-run safe)"
  if [[ ! -f "$ROOT_DIR/package.json" ]]; then
    echo "ERROR: Missing package.json at repository root." >&2
    write_status "step1" "FAIL" "Missing package.json"
    exit 1
  fi
  local sha
  sha="$(detect_git_sha)"
  local detail="Workspace verified (sha=$sha, branch=$BRANCH, qualifyingOnly=$QUALIFYING_ONLY, remoteUrl=${REMOTE_URL:-none})"
  write_status "step1" "PASS" "$detail"
  echo "[auto_update_3step] $detail"
}

step_2() {
  echo "[auto_update_3step] Step [2/3] Type-check, Vite build, release manifest & SHA-256 sums"
  (
    cd "$ROOT_DIR"
    npm run lint
    npm run build
  )

  if [[ ! -f "$DIST_DIR/index.html" ]]; then
    echo "ERROR: Expected Vite output $DIST_DIR/index.html was not generated." >&2
    write_status "step2" "FAIL" "Missing dist/index.html"
    exit 1
  fi

  # Compute real SHA-256 checksums across built files (space-safe, null-delimited)
  (
    cd "$DIST_DIR"
    find . -type f ! -name "SHA256SUMS.release" ! -name "release-manifest.json" -print0 \
      | LC_ALL=C sort -z \
      | xargs -0 -r sha256sum > SHA256SUMS.release
  )

  if [[ ! -s "$SHA_FILE" ]]; then
    echo "ERROR: No built files found in $DIST_DIR for SHA256SUMS.release." >&2
    write_status "step2" "FAIL" "No built files found in dist/"
    exit 1
  fi

  local sha
  sha="$(detect_git_sha)"
  local ts
  ts="$(timestamp_utc)"
  local tag_val="${RELEASE_TAG:-v2.0.0-${sha}}"

  node -e '
    const fs = require("fs");
    const path = require("path");
    const distDir = process.argv[1];
    const pkg = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
    const sumLines = fs.readFileSync(path.join(distDir, "SHA256SUMS.release"), "utf8")
      .trim()
      .split(/\r?\n/)
      .filter(Boolean);
    let totalBytes = 0;
    const files = sumLines.map((line) => {
      const m = line.match(/^([a-f0-9]{64})\s+\*?(.+)$/);
      if (!m) return null;
      const rel = m[2].replace(/^\.\//, "");
      const size = fs.statSync(path.join(distDir, rel)).size;
      totalBytes += size;
      return { path: rel, sha256: m[1], bytes: size };
    }).filter(Boolean);
    const manifest = {
      schema: "L-EEG-R2-VITE-RELEASE-MANIFEST-v2",
      name: pkg.name,
      version: pkg.version,
      releaseTag: process.argv[3],
      commitShortSha: process.argv[4],
      generatedAt: process.argv[5],
      dryRunSafe: true,
      fileCount: files.length,
      totalBytes,
      files,
    };
    fs.writeFileSync(path.join(distDir, "release-manifest.json"), JSON.stringify(manifest, null, 2) + "\n");
  ' "$DIST_DIR" "$ROOT_DIR/package.json" "$tag_val" "$sha" "$ts"

  write_status "step2" "PASS" "Built dist/ and generated release-manifest.json + SHA256SUMS.release"
  echo "[auto_update_3step] Generated $MANIFEST_FILE and $SHA_FILE"
}

step_3() {
  echo "[auto_update_3step] Step [3/3] Checksum verify & safe promotion gate (mode=$PUSH_MODE)"
  if [[ ! -f "$SHA_FILE" || ! -f "$MANIFEST_FILE" ]]; then
    echo "ERROR: Missing $SHA_FILE or $MANIFEST_FILE. Run --step 2 first." >&2
    write_status "step3" "FAIL" "Missing release artifacts from step 2"
    exit 1
  fi

  (
    cd "$DIST_DIR"
    sha256sum -c SHA256SUMS.release
  )

  # Verify manifest schema and exact entry count match SHA256SUMS.release
  node -e '
    const fs = require("fs");
    const manifest = JSON.parse(fs.readFileSync(process.argv[1], "utf8"));
    const lines = fs.readFileSync(process.argv[2], "utf8").trim().split(/\r?\n/).filter(Boolean);
    if (!Array.isArray(manifest.files) || manifest.fileCount !== lines.length || manifest.files.length !== lines.length) {
      console.error("ERROR: Manifest fileCount mismatch", { fileCount: manifest.fileCount, files: manifest.files?.length, sums: lines.length });
      process.exit(1);
    }
    console.log("[auto_update_3step] Manifest OK: " + manifest.fileCount + " files, " + manifest.totalBytes + " bytes");
  ' "$MANIFEST_FILE" "$SHA_FILE"

  local note="SHA256SUMS.release & release-manifest.json verified"
  if [[ "$RESTART_SERVER" == "true" ]]; then
    if [[ -f "$ROOT_DIR/scripts/ci_server_smoke.mjs" ]]; then
      (cd "$ROOT_DIR" && node scripts/ci_server_smoke.mjs)
      note="${note}; server.ts runtime smoke check passed (runtime=$RUNTIME)"
    else
      note="${note}; server restart skipped in safe dry-run (runtime=$RUNTIME)"
    fi
  fi
  if [[ "$PUSH_MODE" == "no-push" ]]; then
    note="${note}; git push/tag skipped (--no-push)"
  else
    note="${note}; push requested (requires explicit contents: write opt-in, publishRelease=$PUBLISH_RELEASE) — not executed by local verifier"
  fi

  write_status "step3" "PASS" "$note"
  echo "[auto_update_3step] $note"
}

if [[ "$STOP_SERVER" == "true" && -z "$STEP" ]]; then
  echo "[auto_update_3step] --stop-server: no background process started in safe dry-run mode."
  write_status "stopServer" "PASS" "No background server running"
  exit 0
fi

case "$STEP" in
  1) step_1 ;;
  2) step_2 ;;
  3) step_3 ;;
  *)
    echo "Usage: $0 --step {1|2|3} [--qualifying-only] [--no-push] [--stop-server]" >&2
    exit 2
    ;;
esac

if [[ "$STOP_SERVER" == "true" ]]; then
  echo "[auto_update_3step] --stop-server: clean exit."
  write_status "stopServer" "PASS" "No background server running"
fi
