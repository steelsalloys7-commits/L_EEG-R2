# GitHub Upload & Android APK Build Guide

This repository is pre-configured to build **L_EEG-R2** Android APKs (`offline`, `lan`, and `online` flavors) automatically in GitHub Actions once pushed to GitHub.

## 1. Upload / Push to GitHub

1. Push the repository to your GitHub repo (`main` branch). The `.gitignore` already excludes `node_modules/`, `dist/`, `app/build/`, `*.apk`, `*.aab`, `ci-logs/`, and all `*.jks` / `*.keystore` signing files.
2. In GitHub, open the **Actions** tab and verify workflows are enabled.

## 2. Build APKs in GitHub Actions

The **Android APK Build & Verify** workflow (`.github/workflows/android.yml`) runs automatically on pushes/PRs touching Android or Gradle files, or manually anytime via **Actions → Android APK Build & Verify → Run workflow**.

Toolchain pinned for Android 16 compatibility:
- **JDK 17** (Eclipse Temurin)
- **Gradle 8.11.1** (`gradle/actions/setup-gradle@v4`)
- **Android Gradle Plugin 8.9.1** (`gradle/libs.versions.toml`)
- **Kotlin 2.0.21**
- **compileSdk / targetSdk 36**, **minSdk 29**
- **Build Tools 36.0.0**

Flavor package IDs (install side-by-side without overwriting each other):
- **`offline`** (default): `com.steelsalloys.leeg` (`ALLOW_ONLINE_EGRESS = false`)
- **`lan`**: `com.steelsalloys.leeg.lan` (`ALLOW_ONLINE_EGRESS = false`)
- **`online`**: `com.steelsalloys.leeg.online` (`ALLOW_ONLINE_EGRESS = true`)

Included Android build assets:
- Adaptive vector launcher icons (`ic_launcher` / `ic_launcher_round` under `res/mipmap-anydpi-v26/` and `res/drawable/`).
- Android 15/16 edge-to-edge theme (`res/values-v35/themes.xml`) without deprecated bar color attributes.
- API 29–30 `ACCESS_FINE_LOCATION` (`maxSdkVersion="30"`) and API 31+ `BLUETOOTH_SCAN` (`neverForLocation`) / `BLUETOOTH_CONNECT` declarations with `tools:targetApi="s"` annotations.
- Batched unit tests, full-flavor Android Lint (`offline`, `lan`, `online`), and SHA-256 checksum sealing via `scripts/android_dev.sh`.

Manual dispatch options:
- **Flavor**: `all` (default: `offline`, `lan`, `online`), or a single flavor (`offline`, `lan`, `online`).
- **Build release APKs**: `true` (signed when all 4 `ANDROID_KEYSTORE_*` secrets are configured; unsigned when none are set).
- **Run emulator checks**: `true` (installs the `offline` debug APK, checks BLE permissions including legacy API 30 rules, and verifies `ACTION_ASSIST` launch on **API 30** and **API 36**).

### Downloadable Artifacts
After a run finishes, open the workflow run and download:
- **`debug-apks`** — ready-to-install debug APKs + `SHA256SUMS` (e.g. `app/build/outputs/apk/offline/debug/app-offline-debug.apk`).
- **`offline-debug-apk`** — standalone `offline` debug APK + `SHA256SUMS` consumed by the API 30/36 emulator verification matrix.
- **`release-apks`** — signed or unsigned release APKs + `SHA256SUMS` (when `build_release` is `true`).
- **`android-reports`** — JUnit unit test HTML reports and Android Lint reports across built flavor(s).

## 3. Optional: Signed Release APKs

By default (no secrets set), CI builds installable **debug APKs** and **unsigned release APKs**. Partial or typoed signing env vars fail fast with a `GradleException` instead of silently producing an unsigned build. To enable signed release APKs, add **all four** secrets under **GitHub Repo → Settings → Secrets and variables → Actions**:

| Secret Name | Value |
| --- | --- |
| `ANDROID_KEYSTORE_BASE64` | Base64-encoded `.jks` keystore (`base64 -w0 release.jks`) |
| `ANDROID_KEYSTORE_PASSWORD` | Keystore password |
| `ANDROID_KEY_ALIAS` | Signing key alias |
| `ANDROID_KEY_PASSWORD` | Signing key password |

The workflow decodes the keystore solely into `$RUNNER_TEMP/leeg-release.jks` during the release step and deletes it in an `if: always()` cleanup step. Never commit keystores or passwords into the repository.

## 4. Verify Downloaded APK Checksum Locally

```bash
sha256sum -c SHA256SUMS
```

## 5. Local Wrapper Generation (Optional)

GitHub Actions installs Gradle `8.11.1` automatically via `gradle/actions/setup-gradle@v4`, and `gradlew` / `scripts/android_dev.sh` fall back to system `gradle` when `gradle/wrapper/gradle-wrapper.jar` is absent. To commit a self-contained wrapper JAR from a local machine with Gradle `8.11.1`:

```bash
gradle wrapper
```

## 6. Companion GitHub Workflows

- `.github/workflows/static.yml` — Deploys the React/Vite web bundle (`./dist`) to GitHub Pages on pushes to `main`.
- `.github/workflows/readme-watch.yml` — Validates relative links, referenced scripts, and secret hygiene in `README.md`.
- `.github/workflows/auto-update-3step.yml` — Safe dry-run nightly 3-Step Auto-Updater.
- `.github/workflows/jekyll-gh-pages.yml` — Manual dispatch only (prevents Pages concurrency conflicts).
