# GitHub Upload & Android APK Build Guide

This repository is pre-configured to build **L_EEG-R2** Android APKs (`offline`, `lan`, and `online` flavors) automatically in GitHub Actions once pushed to GitHub.

## 1. Upload / Push to GitHub

1. Push the repository to your GitHub repo (`main` branch). The `.gitignore` already excludes `node_modules/`, `dist/`, `app/build/`, `*.apk`, `*.aab`, and all `*.jks` / `*.keystore` signing files.
2. In GitHub, open the **Actions** tab and verify workflows are enabled.

## 2. Build APKs in GitHub Actions

The **Android APK Build & Verify** workflow (`.github/workflows/android.yml`) runs automatically on pushes touching Android/Gradle files, or manually anytime via **Actions → Android APK Build & Verify → Run workflow**.

Toolchain pinned for Android 16 compatibility:
- **JDK 17** (Eclipse Temurin)
- **Gradle 8.11.1** (`gradle/actions/setup-gradle@v4`)
- **Android Gradle Plugin 8.9.1** (`gradle/libs.versions.toml`)
- **compileSdk / targetSdk 36**, **minSdk 29**
- **Build Tools 36.0.0**

Manual dispatch options:
- **Flavor**: `all` (default: `offline`, `lan`, `online`), or a single flavor.
- **Build release APKs**: `true` (produces signed release APKs if secrets are set; otherwise unsigned release APKs).
- **Run emulator checks**: `true` (tests install, BLE permissions, and `ACTION_ASSIST` launch on **API 30** and **API 36**).

### Downloadable Artifacts
After a run finishes, open the workflow run and download:
- **`debug-apks`** — ready-to-install debug APKs + `SHA256SUMS` (e.g. `app/build/outputs/apk/offline/debug/app-offline-debug.apk`).
- **`release-apks`** — signed or unsigned release APKs + `SHA256SUMS`.
- **`android-reports`** — JUnit unit test HTML reports and Android Lint reports.

## 3. Optional: Signed Release APKs

By default (no secrets required), CI builds installable **debug APKs** and **unsigned release APKs**. To enable signed release APKs automatically, add these four secrets under **GitHub Repo → Settings → Secrets and variables → Actions**:

| Secret Name | Value |
| --- | --- |
| `ANDROID_KEYSTORE_BASE64` | Base64-encoded `.jks` keystore (`base64 -w0 release.jks`) |
| `ANDROID_KEYSTORE_PASSWORD` | Keystore password |
| `ANDROID_KEY_ALIAS` | Signing key alias |
| `ANDROID_KEY_PASSWORD` | Signing key password |

The workflow decodes the keystore solely into `$RUNNER_TEMP/leeg-release.jks` during the release task and deletes it in an `if: always()` cleanup step. Never commit keystores or passwords into the repository.

## 4. Verify Downloaded APK Checksum Locally

```bash
sha256sum -c SHA256SUMS
```

## 5. GitHub Pages (Web Reference Track)

- `.github/workflows/static.yml` deploys the React/Vite web bundle (`./dist`) to GitHub Pages on pushes to `main`.
- Enable **Settings → Pages → Source: GitHub Actions** once after uploading.
- `.github/workflows/jekyll-gh-pages.yml` is `workflow_dispatch` only so it never conflicts with the Vite Pages deployment.
