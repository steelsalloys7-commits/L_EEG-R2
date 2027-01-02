> [!IMPORTANT]
> ## 🚀 Live app: [steelsalloys7-commits.github.io/L_EEG-R2](https://steelsalloys7-commits.github.io/L_EEG-R2/)
> The hosted build is a static web preview. The Wave-Round Probe shows OFFLINE unless a backend is reachable and `VITE_PROBE_BASE_URL` is configured for the Pages build (see the Pages workflow and `PROBE_CORS_ORIGINS` in `server.ts`).

# L_EEG-R2 / SY4-EEG BlockMind (Dual-Track Repository)

This repository maintains **two clearly separated tracks** side by side:

1. **Web Reference Track (repository root)** — React 19, Vite 6, TypeScript, and Tailwind CSS interactive cockpit featuring real-time WebGL shaders, the **Sub-Threshold Lattice II** mesh animation, preset/export tooling, and browser-side simulators.
2. **Native Android Track (`:app`, API 29–36)** — Restored **P0–P1 Kotlin foundation** with Gradle configuration, loopback-only network security policy, `TripartiteAuthorityGate`, `ShieldLowstackPolicy`, `NetworkPolicy`, `PressureBandChecks`, `OdmLoopbackClient`, and JUnit unit tests.

> **Security & Compatibility Distinction**
> Browser `localStorage` (`sy4_eeg_blockmind_vault_v1`), simulated SHA-256 verdicts, and simulated BLE/EEG/ODM panels are **web preview simulations only**. They are not equivalent to Android Room, Android Keystore, physical sensor drivers, or APK integrity seals. The Vite development/preview server binds `0.0.0.0:3000`, which is separate from the native Android loopback-only ODM endpoint (`http://127.0.0.1:8420/api/health`).

## Web Reference Track Features

- **WebGL Raymarch Viewport & Lattice II**: Four compiled GLSL shaders (`Hex Reflex Core`, `Mandelbulb 3D`, `Voronoi Lattice`, `Crystal Neural`) plus the interactive **Sub-Threshold Lattice II** loading, processing, and ambient overlay.
- **10 HUD Subsystems**: `Tunnel`, `Audio`, `EEG / RGB`, `Unicritic`, `Codex`, `SPECT`, `Control`, `OFSM` (exact Three-OFSM model + client BFS verifier), `Ops` (3-Step Auto-Updater simulator + **Android Compatibility Matrix**), and `Assist` (cross-compatible local Assistant pipeline with auto-detected device profile, manual per-device overrides, `SpeechSynthesis` TTS, STT with text fallback, Local Menu AI, and User Approval Gate).
- **Preset & Export Hub**: Built-in and custom `localStorage` presets with `.json`, `.csv`, and `.md` exports (including the native Android API 29–36 reconciliation summary).
- **Live Web Audio Engine, 360° HRTF Orbit & Audio-Visual Lane Sync** (`Audio` tab + persistent audio bar): Background-optimized offline Web Audio stereo binaural/isochronic engine (`latencyHint: 'playback'`, anti-crackle master limiter + 2× soft-clip guard, `MediaSession` lock-screen controls, auto-resume) locked to the Express async SSE Wave-Round Probe (`server.ts`) with **Deliberate Focus** and **Overnight Sleep** modes, 4 listening profiles (with mono-safe speaker collapse), **360° HRTF antipodal orbital panning**, **quintic S-curve softened transitions**, 6 **Probe Personalization** sliders (`360° Spread`, `Orbit Speed`, `Complexity`, `Goal Diversion`, `Diversion Bias`, `Adaptation Rate`), fail-closed **DeviceLease** DSP calibration (`shared/probeLeaseDsp.ts`), zero-allocation **Audio-Visual Lane Sync** driving all 4 WebGL shaders + viewport orbital lane overlay + Sub-Threshold Lattice II, 2048-pt FFT oscilloscope, 7-band peak-hold meters, and `.csv`/`.json` export. See [Audio Engine & Wave-Round Probe Architecture](./docs/AUDIO_ENGINE_ARCHITECTURE.md).

## Native Android Foundation (`:app`, P0–P1 + Assistant Contracts)

- **SDK Targets**: `minSdk = 29` (Android 10), `compileSdk = 36`, `targetSdk = 36` (Android 16).
- **Product Flavors**: `offline` (default, air-gapped loopback only), `lan`, and `online` (allowlisted HTTPS host only).
- **Implemented** (pending GitHub Actions / local Android SDK execution):
  - Gradle root configuration, version catalog (`gradle/libs.versions.toml`), `gradlew`, and `:app` build script.
  - APKs are universal: no `splits`/`abiFilters`/NDK, pure Kotlin + bundled web assets, so one APK runs on arm64-v8a, armeabi-v7a, x86 and x86_64 (API 29–36).
  - `MainActivity` handling `ACTION_ASSIST` + live device capability readout (`RoleManager.ROLE_ASSISTANT`, `SpeechRecognizer` availability, API level) + API 29–36 BLE permission manifest.
  - Kotlin ports + JUnit tests: `TripartiteAuthorityGate`, `ShieldLowstackPolicy`, `NetworkPolicy`, `PressureBandChecks`, `OdmLoopbackClient` (fail-closed `127.0.0.1` / `localhost` health client), and `AssistantPipeline` (`DeviceCapabilityProfile`, `DeviceAdjustmentOverrides`, `CapabilityRegistry`, `LocalIntentRouter`, `UserApprovalGate`, `AllowlistedDeviceActionExecutor`, and `AssistantSession`).
- **Deferred (not yet implemented)**:
  - Full Compose `VoiceInteractionService` overlay UI, offline embedded ASR model weights, Room + Keystore encrypted vault, and physical BLE/IMU sensor drivers.

## Verification Commands

📄 **[Download the step-by-step Termux / terminal guide (PDF)](https://github.com/steelsalloys7-commits/L_EEG-R2/raw/main/docs/wiki.pdf)**

### Web Application (root)

```bash
npm install
npm run dev          # Starts Express + Vite middleware (tsx server.ts) on http://0.0.0.0:3000
npm run lint         # Type-checks client (tsconfig.json) and server + shared contracts (tsconfig.server.json)
npm run build        # Builds production bundle into ./dist
npm run test:probe   # Runs 16 automated DSP, lease, orbit, personalization & AV-sync checks
npm run check:server # Runs Express wave-probe server smoke check
npm run verify       # Runs lint + build + test:probe + check:server
npm start            # Serves ./dist in production mode (run npm run build first)
npm run preview      # Previews static production bundle
```

### Native Android (`:app`, requires Android SDK + JDK 17 + Gradle 8.11.1 or CI)

```bash
scripts/android_dev.sh all              # Unit tests, offline debug APK build, SHA256SUMS verify
scripts/android_dev.sh install          # Install and launch offline debug APK via adb
scripts/ble_permission_check.sh         # Verify API-appropriate BLE permissions on target device
```

If `gradle/wrapper/gradle-wrapper.jar` is not yet generated locally, `gradlew` and `scripts/android_dev.sh` fall back to system `gradle` (provided automatically by GitHub Actions `gradle/actions/setup-gradle`). To generate the wrapper jar locally with Gradle 8.11.1 installed, run `gradle wrapper`.

## GitHub Actions Workflows

- `.github/workflows/android.yml` — Pinned Actions (`checkout@v4`, `setup-java@v4`, `setup-android@v3`, `setup-gradle@v4`, `upload-artifact@v4`, `download-artifact@v4`, `android-emulator-runner@v2.38.0`); builds `:app` debug & optional signed/unsigned release APKs across `offline`/`lan`/`online` flavors with AGP `8.9.1` + Gradle `8.11.1`, runs unit tests & Android Lint, seals & verifies real APK `SHA256SUMS`, and verifies install + BLE permissions + `ACTION_ASSIST` on **API 30** and **API 36** (`google_apis` target, guarded KVM & boot-completion wait). See [GitHub Upload & Android APK Build Guide](./docs/ANDROID_CI_UPLOAD_GUIDE.md).
- `.github/workflows/static.yml` — Node 22 client + server type-check and single subpath-safe Vite build deploying `./dist` to GitHub Pages.
- `.github/workflows/jekyll-gh-pages.yml` — Manual dispatch only with `_config.yml` source exclusions (prevents Pages concurrency conflicts and JSX/Liquid build failures).
- `.github/workflows/readme-watch.yml` — Validates relative Markdown links, referenced scripts, referenced workflows, and zero hardcoded secrets.
- `.github/workflows/auto-update-3step.yml` — Safe dry-run nightly 3-Step Auto-Updater on Node 22 pinned to `@v4`, backed by `scripts/auto_update_3step.sh` (space-safe SHA-256 hashing of real Vite `dist/` outputs). See [Auto-Update & Jekyll Workflow Review](./docs/AUTO_UPDATE_REVIEW.md).
