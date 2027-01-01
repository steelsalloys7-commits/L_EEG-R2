# Glossary

Project terms used across the README, [SPECIFICATION.md](../SPECIFICATION.md), the wiki and the Kotlin sources.
Each entry points to where the term is implemented or defined. Terms are listed alphabetically.

| Term | Meaning | Where |
| :-- | :-- | :-- |
| `ALLOW_SIGN` | Gate verdict for a clean pass: every plane passed and a human check is present, so the action may be signed. | `TripartiteGateAction` in `service/` |
| as[core] | RGB biometric stream profiles (cadence, per-channel gains, chromatic pulses) that can drive BlockMind. Simulated, non-clinical data. | Biometrics HUD, `MainActivity.kt` |
| Atlas | Wayfinding layer for ODM targets; tracks "knowability" (whether a state can be verified) and can be re-anchored after a lost path. | `service/AtlasKnowabilityAndOdmService.kt` |
| AudioVisualDrive | Zero-allocation 60 FPS smoothed modulation state (Bass, Mid, High, Onset, Beat, L/R orbit poles, morph) bridging live audio & probe state to all WebGL shaders, viewport overlays, and lattice canvases. | `src/services/audioVisualSync.ts` |
| BlockMind (SY4-EEG BlockMind) | The dual-track EEG-band visualisation core: delta, theta, alpha, beta and gamma bands, stasis and polarity flux. | `app/`, `src/`, Biometrics HUD |
| Cant O-Ring | Open-aperture ring in the Hex-Reflex viewport (24.5° cant) with Jump In and Jump Out camera modes. The centre stays unobstructed. | `ui/components/GlslViewport.kt` |
| Codex | In-app SHA-256 script verifier. Seals scripts, shaders and whitepapers into the Room `script_verifications` table. | `CodexAndShaHudDeck`, `data/SpectDao.kt` |
| Core Tension strings | Harmonic strings drawn around the Cant O-Ring perimeter in the Compose viewport. | `GlslViewport.kt` |
| `DeviceLease` | Fail-closed device/epoch lease guarding DSP probe blocks and telemetry frames against stale epoch, wrong device, or non-monotonic sequence replay. | `shared/probeLeaseDsp.ts` |
| Failstack | Quarantine path. When a loadstate fails, or all futures fail, the work is isolated (`SupervisorJob` + `FailstackOnlyVault`) and never merged back. | `service/ModularStackAndLicensingService.kt` |
| `FORCE_DENY` | Gate verdict when a static veto fires or the human check is missing. `FORCE_DENY_UNTIL_LAST_RESULT_TESTING` holds until the last-result test passes. | `TripartiteAuthorityGate` |
| hashFact | Integrity record pairing a SHA-256 digest (`SHA256SUMS`) with AES-256-GCM authenticated data. | `scripts/android_dev.sh`, wiki parity manifest *(legacy: `verify_and_package.sh`)* |
| Hex-Reflex | The GLSL raymarcher of a helically twisted hexagonal lattice (reflex core, boundary shield, heal wave, and audio-synced L/R orbital poles). | `src/shaders/axiomShaders.ts`, `shader/AxiomShaders.kt` |
| HRTF Orbital Field | Shared 360° spatial coordinate model keeping L/R binaural voices antipodal (`180°` apart), shimmer elevated on a `2×` halo, and `SPEAKER_ISOCRON` collapsed mono-safe at `0%` spread. | `shared/waveProbeContract.ts` (`computeSpatialOrbitPositions`) |
| Intercycle | The four-phase evaluation loop run by the Tripartite Authority Gate for each input. | `runFourPhaseIntercycle` |
| Lex Forensica Baselina | The forensic baseline and override stack: `O(s) = (b0 × b1 × b2 × b3) × anom × over`. | `SPECIFICATION.md` |
| Loadstate | A loaded unit of state or configuration. Loadstate failures are separated into the Failstack. | `loadstateFailSeparationRule` |
| MetaEye-Void | Companion Rust core and FFI stubs (zeroize-on-drop, `mlock`, offline SQLx). Not included in this repository. | `SPECIFICATION.md` |
| ODM | Native Android loopback-only health target (`http://127.0.0.1:8420/api/health`). *(Legacy Node wrapper `server.cjs` / `odm_stack_ctl.sh` are not bundled in this repo root.)* | `app/.../OdmLoopbackClient.kt` |
| Osa-A-X | Simulated sensor-node axis (`Osa-A-X-00..09`), one of the three Unicritic consensus axes. | `local://osa-a-x/intake` |
| Outstatement | An outgoing statement or result. It stays denied until verification passes (`verify:Outstatement`). | `verifyOutstatementVerdict` |
| Planes | The three Shield-Lowstack checks: local path, online egress and inbound intent. | `ShieldLowstackPolicy.kt` |
| Probe Personalization | Six bounded sliders (`spatialSpreadPct`, `orbitSpeedPct`, `complexityPct`, `goalDiversionPct`, `diversionBiasPct`, `adaptationRatePct`) modulating the backend probe strictly inside mode ceilings. | `shared/waveProbeContract.ts`, `AudioTelemetryPanel.tsx` |
| Protocol O | Wire-event and certificate sublayer, with gate modals, whose results are sealed to the Codex. | `service/ProtocolOIntegrityCoreService.kt` |
| Quintic Transition Morph | Smootherstep S-curve envelope (`edgeWindow: 0.26`, floor `0.78 / 0.80`) providing kink-free entry/exit swells between wave rounds. | `server.ts`, `audioTelemetryService.ts` |
| Shield-Lowstack Policy | Combined policy: all planes and the Tripartite gate must pass. Egress is off by default, https only and allowlisted. | `ShieldLowstackPolicy.kt`, [wiki](./SHIELD_LOWSTACK_WIKI.md) |
| Tripartite Authority Gate | Ranked authority check: Moral (Ω) over Press/Media (Δ) over Institutional (◈). Produces `ALLOW_SIGN` or `FORCE_DENY`. | `TripartiteAuthorityGate.kt` |
| Unicircle | Wrapper that keeps the app and the `:8420` daemon running together across restarts ("altoOS" mode). | `unicircleWrapperRule` |
| Unicritic | Multi-axis consensus engine across the GLSL, SY4-EEG and Osa-A-X axes. It flags critical drift or out-of-bounds shader uniforms. | `UnicriticHudDeck` |
| Wave-Round Probe | Authoritative Express SSE daemon (`server.ts`, port `3000`, `250 ms` tick) driving EEG wave-round targets, mode ceilings (`DELIBERATE` / `SLEEP`), and `DeviceLease` calibration. | `server.ts`, `docs/AUDIO_ENGINE_ARCHITECTURE.md` |

## Status labels

| Label | Meaning |
| :-- | :-- |
| `offline` / `lan` / `online` | Build flavours. Only `lan` and `online` declare `INTERNET`. |
| Non-clinical | All EEG and biometric streams are simulations for software and visualisation work, not medical data. |
