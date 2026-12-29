# Auto-Update & Jekyll Workflow Review

Review date: **29 December 2026**
Scope: `.github/workflows/auto-update-3step.yml` and `.github/workflows/jekyll-gh-pages.yml`

## Summary Verdict

Both workflow files contained unverified Dependabot major-version bumps, and `auto-update-3step.yml` referenced a missing backing script (`scripts/auto_update_3step.sh`) and legacy release artifacts not produced by the current Vite build. Both workflows have now been pinned to verified stable Action versions, hardened to safe least-privilege defaults, and backed by an executable dry-run script verified against the real `dist/` bundle.

## Findings & Remediation Matrix

| Finding | File | Previous State | Remediated State |
| --- | --- | --- | --- |
| Unverified Action majors | `auto-update-3step.yml` | `checkout@v7`, `setup-node@v7`, `upload-artifact@v7` | Pinned to `checkout@v4`, `setup-node@v4`, `upload-artifact@v4` |
| Missing backing script | `auto-update-3step.yml` | Calls `scripts/auto_update_3step.sh` (missing) | Added executable `scripts/auto_update_3step.sh` implementing Steps 1–3 and `--stop-server` |
| Missing legacy artifacts | `auto-update-3step.yml` | Required `l-eeg-personal-release-bundle.cjs` & `l-eeg-personal-inlined.html` | Uploads real Vite outputs (`dist/index.html`, `dist/assets/**`), generated `dist/release-manifest.json`, `dist/SHA256SUMS.release`, and `build/auto-update-status.json` |
| Overbroad nightly write default | `auto-update-3step.yml` | Job `contents: write`, `push_release_tag: true` by default | Least-privilege `contents: read`, `push_release_tag: false`, `publish_github_release: false` (dry-run safe) |
| Missing dependency install | `auto-update-3step.yml` | No `npm install` before Step 2 build | Added `npm install` after `setup-node@v4` |
| Mixed/unverified Action majors | `jekyll-gh-pages.yml` | `checkout@v7`, `configure-pages@v6`, `upload-pages-artifact@v5` with `deploy-pages@v4` | Unified to `checkout@v4`, `configure-pages@v5`, `upload-pages-artifact@v3`, `deploy-pages@v4` |
| Pages concurrency safety | `jekyll-gh-pages.yml` | Trigger already `workflow_dispatch` only | Preserved `workflow_dispatch` only so it never collides with Vite `static.yml` |

## What `scripts/auto_update_3step.sh` Verifies

1. **Step `[1/3]` (`--step 1`)**: Confirms repository root manifest (`package.json`), captures git short SHA (or `local-nogit` outside git), and records step status to `build/auto-update-status.json`.
2. **Step `[2/3]` (`--step 2`)**: Runs `npm run lint` (`tsc --noEmit`) and `npm run build` (`vite build`), hashes every built file in `dist/` into `dist/SHA256SUMS.release`, and writes `dist/release-manifest.json` with real file counts and byte totals.
3. **Step `[3/3]` (`--step 3`)**: Runs `sha256sum -c SHA256SUMS.release` against the built artifacts, logs the safe dry-run gate (`--no-push` skips git tag/push; no background process launched), and updates `build/auto-update-status.json`.
4. **Shutdown (`--stop-server`)**: Clean no-op in dry-run mode so no stray server process remains.

## Local Dry-Run Verification Commands

```bash
bash -n scripts/auto_update_3step.sh
bash scripts/auto_update_3step.sh --step 1 --qualifying-only
bash scripts/auto_update_3step.sh --step 2 --qualifying-only
bash scripts/auto_update_3step.sh --step 3 --qualifying-only --restart-server --runtime bundle --no-push
bash scripts/auto_update_3step.sh --stop-server
```

## Simulation vs. Real Runner Boundary

- The **Ops** tab in the React web app provides an interactive *browser simulation* of the 3-step Merkle/rollback flow for UX exploration.
- Actual nightly cron execution and GitHub artifact uploads happen only on **GitHub Actions** runners (`ubuntu-latest`).
