# SY4-EEG BlockMind (React Web Edition)

A React, Vite, TypeScript, and Tailwind CSS rewrite of the **SY4-EEG BlockMind** Android application. The app runs fully client-side in offline, zero-secret mode with real-time WebGL fragment shaders, deterministic security policy simulators, and `localStorage` persistence.

## Features

- **WebGL Raymarch Viewport**: Interactive GLSL viewport running four ported shaders (`Hex Reflex Core`, `Mandelbulb 3D`, `Voronoi Lattice`, and `Crystal Neural`) with orbital pointer drag, Screen Filter Ant 2D canvas overlay, image texture projection, and Unicritic chromatic drift distortion.
- **Tunnel Tab**: Frame telemetry sparklines, fracture injection, self-heal repackaging, 10-second WebGL benchmark sweep, rotating frequency & GLSL gate controls, Atlas Knowability 7-band FFT view, ODM allowlist command simulator, and local-only 6-node interconnect gate checks.
- **EEG / RGB Tab**: `as[core]` RGB biometric stream simulation with channel pulses and gains, RGB cognitive mode presets, 5-band EEG sliders (`delta`..`gamma`), Contract Phase & `Osa A-X-00..09` matrix, and Unicircle symbolic pressure hint lookup.
- **Unicritic Tab**: Live Tri-Axis consensus verdict (`OPTIMAL` / `ADMONITIO` / `CRITICUS`), drift stress injection, single-axis and full remediation, interactive Tripartite Authority Gate 4-phase simulator, Shield-Lowstack 3-plane policy tester, and persisted verdict ledger.
- **Codex Tab**: Pure-JS SHA-256 script sanitizer and verifier (`Čištění skriptu SHA-256`), Paid-vs-Free corporate decay simulator, Metallurgia anti-magnetic alloy presets, licensing drift/self-correct guard, Lex Forensica tables, and a searchable 13-entry Rust/OpenAPI catalog.
- **SPECT Tab**: Inverted developer stats (`1000 / ms` FPS and stability index), 6-path SPECT room sensor bus monitor with filtering and sparklines, persisted `localStorage` record tables, clear-all confirmation, and JSON vault export.
- **Interactive Modals**: GLSL shader source viewer, 10-second benchmark report, sandboxed local profiler HTML viewer, Protocol O deterministic probe runner with volatile in-memory session certificate, and Screen Filter Ant Studio with procedural 512px lattice generator and local image upload.

## Local Persistence & Simulation Notes

- **Zero-Secret / Offline Mode**: No API keys, cloud services, or external network requests are required.
- **Storage**: Records that originally lived in Android Room SQLite are persisted in browser `localStorage` under `sy4_eeg_blockmind_vault_v1`.
- **Hardware & Native Stubs**: Native Android BLE/IMU sensors, Termux shell execution, and audio hardware synthesis are replaced by deterministic browser simulations.

## Scripts

```bash
npm install
npm run dev      # Starts Vite dev server on http://0.0.0.0:3000
npm run lint     # Runs tsc --noEmit
npm run build    # Builds production bundle
npm run preview  # Previews production bundle
```
