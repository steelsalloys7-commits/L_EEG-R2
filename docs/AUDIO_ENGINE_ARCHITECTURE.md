# Audio Engine & Backend Wave-Round Probe Architecture

This document describes the Web Audio engine and probe control path. Screen-off playback, physical HRTF output and audio/visual phase synchronization are **not verified or guaranteed**.

## APK audit and open limitations

| Finding | Evidence and status |
| :--- | :--- |
| APK playback | `src/services/audioTelemetryService.ts:317-366,730-886` creates Web Audio oscillators and connects them through the analyser, safety chain and monitor gain to `AudioContext.destination`. Synth uses HRTF `PannerNode`s when available (`:678-695`), otherwise `StereoPannerNode`; file input connects directly to the analyser (`:1081-1093`). The context is created on demand, not merely by opening the APK. No native spatial output renderer is present. |
| Native capture is not playback | `app/src/main/java/com/steelsalloys/leeg/MainActivity.kt:123-124,417-475` attaches TTS and probe bridges to the HTTPS appassets WebView; mixed content and file/content access remain disabled. `service/ProbeCaptureService.kt:71-105,123-177` owns `AudioRecord` under a microphone foreground service. `ProbeFrameBridge.kt:16-42` and `ProbeJsBridge.kt:30-38,54-85` expose status and capture frames; `src/hooks/useAudioTelemetry.ts:313-371` consumes them as microphone telemetry, not playback. |
| Backend availability | `MainActivity.kt:437-445,477-510` intercepts the appassets host and can return the HTML entry for extensionless paths. The hook fetches relative `/api/wave-probe/state` and opens relative SSE (`src/hooks/useAudioTelemetry.ts:495-529`); these therefore do not automatically reach the separate loopback server in the APK. Failed connections enter the local simulated probe (`:249-260`). This is a confirmed routing boundary, not proof of the reported device's failure. Mixed-content, origin and flavor restrictions have not been relaxed. |
| Control versus audio clock | `server.ts:794-810,856-879,948-975` broadcasts timed control snapshots; `shared/probeLeaseDsp.ts:429-455` gates mixed blocks on lease/calibration. `shared/waveProbeContract.ts:564-607` maps degree targets to 3D points. `audioVisualSync.ts:181-210,253-293` instead advances a visual beat using render `dt` and synthesizes probe-only visual energy. `GlslViewport.tsx:137-180,210-215` and `SubThresholdLatticeCanvas.tsx:210-223` consume this visual drive. It is not a sample-position timeline or evidence of audible movement. |
| Misleading defaults and activity | The orbit panel formerly displayed fallback coordinates as live data, and the analyser marked a suspended context active. The panel now reports unavailable coordinates and labels the probe/renderer; frame activity requires a running context. An active analyser is still not proof of audible output (monitor may be muted). |
| Packaging and version | `app/build.gradle.kts:101-125` rebuilds and synchronizes Vite assets and now verifies their content and script entry before `preBuild`; installed APK version or stale assets remain possible device-specific causes, not established facts. Compare installed version and build identity before diagnosing. |
| Remaining risks | No native screen-off playback service, authoritative playback timeline, bounded extrapolation or full generation-aware bridge exists. File spatialization, stale/out-of-order target protection, route changes, focus/TTS coexistence, and audible HRTF behavior require further work and device testing. A microphone foreground notification is not a playback service. |

The current coordinate helper uses degrees, listener up +Y and forward -Z; panner positions are in metres. Renderer parameters glide independently from the visual geometry, so matching targets does not imply matching positions at a given output sample. The actual output route, hardware spatialization, and Bluetooth/USB latency are not exposed by this UI.

### Verification and device follow-up

`npm ci`, `npm run lint`, `npm run test:probe`, `npm run build:android-assets`, and `npm run verify` passed in the audit environment. The asset verifier passed for the synchronized bundle and rejected a modified copy. A desktop browser showed `uninitialized · none` before synth start and `running · HRTF` after start; this did not test audible output. `./gradlew :app:tasks --all` failed because the wrapper JAR was missing. System Gradle 9.9.3 could not resolve the uncached Android plugin 9.5.3 in offline mode, so the requested offline/lan/online unit, lint and debug APK tasks did not execute. No device was attached.

All checks below are **pending physical-device testing**. Begin at a conservative volume, select headphones, confirm the monitor is unmuted, and record APK version/flavor, Android/WebView versions, route and displayed probe/renderer state.

| Check | Procedure |
| :--- | :--- |
| Foreground orbit | With wired headphones, start synth, change orbit controls and compare audible direction with the displayed control state. Repeat speaker/mono mode. |
| Screen off / resume | Start playback, turn screen off, listen for continuity, then unlock and check visual resynchronization; do not assume success from the notification. |
| Start / stop | Stop, background and resume; verify no unintended restart, clicks or stale commands. |
| TTS / focus | Trigger TTS and an external audio interruption; verify understandable speech and expected pause/duck/resume behavior. |
| Capture coexistence | Explicitly grant microphone permission and start/stop native capture while playback is selected; check permission, status and contention. |
| Routes | Repeat with wired, USB and Bluetooth changes, recording latency, fallback and interruption behavior. |

Platform references: [Android local WebView content](https://developer.android.com/develop/ui/views/layout/webapps/load-local-content), [Android audio focus](https://developer.android.com/media/optimize/audio-focus), [Android background audio](https://developer.android.com/about/versions/17/changes/bg-audio), [Web Audio timing and panning](https://www.w3.org/TR/webaudio-1.1/), and [PannerNode channel behavior](https://developer.mozilla.org/en-US/docs/Web/API/PannerNode).

---

## 1. High-Level Data Flow

```text
+-----------------------------------+       SSE (/api/wave-probe/stream)
|  Express Wave-Round Probe Daemon  | ------------------------------------------> +-----------------------------+
|  (server.ts, 250 ms tick loop)    |       POST (/api/wave-probe/cycle)          |  useAudioTelemetry() Hook   |
|  - 6 EEG delta/theta/alpha/beta/  | <------------------------------------------ |  (single root controller)   |
|    gamma combination rounds       |                                             |  - Always pushes DSP params |
|  - 2 modes: DELIBERATE / SLEEP    |       GET (/api/wave-probe/state & /health) |    even when tab is hidden  |
|  - 4 listening profiles           | <------------------------------------------ |  - Coalesces React updates  |
|  - SHA-256 round history sealing  |                                             |  - MediaSession lock-screen |
+-----------------------------------+                                             +--------------+--------------+
                                                                                                 |
                                                                            AudioParam.setTargetAtTime()
                                                                            (native audio rendering thread)
                                                                                                 v
                                                                                  +-----------------------------+
                                                                                  |  audioTelemetryService.ts   |
                                                                                  |  Web Audio Playback Context |
                                                                                  |  latencyHint: 'playback'    |
                                                                                  +--------------+--------------+
                                                                                                 |
                                                                  +------------------------------+------------------------------+
                                                                  | (visible tab only, paused when hidden)                      |
                                                                  v                                                             v
                                                  +------------------------------+                              +-------------------------------+
                                                  | 60 FPS Canvas Oscilloscope   |                              | Persistent AudioControlBar    |
                                                  | & 7-Band FFT (Audio tab)     |                              | GPU-composited RMS meter      |
                                                  +------------------------------+                              +-------------------------------+
```

**Design principle**: Audio synthesis runs exclusively on the browser's high-priority Web Audio rendering thread. JavaScript UI timers (`requestAnimationFrame`) and React re-renders never sit in the audio path.

---

## 2. Stereo Web Audio Signal Chain

The `SYNTH` source constructs a click-free, headroom-staged stereo binaural and isochronic graph governed by the backend probe:

```text
oscLeft  (leftHz + trim)       --> leftGain (0.24)  --> leftPanner  (HRTF L orbit)  --+
oscRight (rightHz + trim)      --> rightGain (0.24) --> rightPanner (HRTF R orbit)  --+
oscSub   (sine, carrier/2)     --> subGain (<=0.22) --> subPanner   (counter-orbit) --+--> pulseGain (base 0.35..0.84)
oscHarm  (sine, 1.5*c+0.25*b)  --> harmGain (<=0.18)--> shimmerPanner (2x halo)     --+      ^
                                                                 ^                           |
                                            oscPan (panRateHz) --+         oscBeat (beatHz, depth <=0.24)
                                                                                             |
                                                                                             v
                                                                                    preFilterPad (0.65)
                                                                                             |
                                                                                             v
                                                                                    warmthFilter (LPF, Q <= 2.6)
                                                                                             |
                                                                                             v
                                                                                    perceptualGain (equal-loudness dB)
                                                                                             |
                                                                                             v
                                                                                    transitionGain (quintic S-curve swell)
                                                                                             |
                                                                                             v
                                                                                    synthLimiter (thr -14, ratio 8)
                                                                                             |
                                                                                             v
                                                                                    synthFadeGain (40ms in, 65ms dip/out)
                                                                                      |
                                           MIC / FILE sources also enter here ------> v
                                                                             analyser (2048-pt FFT, -96..-6 dB)
                                                                                      |
                                                                                      v
                                                                  +-----------------------------------------+
                                                                  | Master Anti-Clip Safety Chain           |
                                                                  | safetyPadGain (0.82, ~-1.7 dB)          |
                                                                  |   -> masterLimiter (-14 dB, knee 24,    |
                                                                  |      ratio 10, 3 ms atk / 220 ms rel)   |
                                                                  |   -> softClipper (WaveShaper 2x,        |
                                                                  |      linear <= 0.65, tanh cap 0.94)     |
                                                                  |   -> monitorGain (0..0.45, 50 ms ramp)  |
                                                                  +-----------------------------------------+
                                                                                      |
                                                                                      v
                                                                               ctx.destination
```

### Background / Screen-Off Playback (Android)

The monitor connects directly to `ctx.destination`. Media Session handlers do not guarantee that the WebView, audio context or local control timers continue when the app is backgrounded; there is no native playback service. Screen-off behavior is pending device validation.

### Headroom & Anti-Crackle Budget

| Stage | Control | Value / Cap | Purpose |
| :--- | :--- | :--- | :--- |
| Hardware Buffer | `AudioContext({ latencyHint })` | `'playback'` | Larger OS render buffer prevents background thread underruns and crackles. |
| Oscillator Bus | `leftGain`, `rightGain`, `subGain`, `harmGain` | `0.24`, `0.24`, `<= 0.22`, `<= 0.18` | Keeps summed waves well under unity before modulation. |
| Isochronic LFO | `pulseBase + modDepth` | `<= 0.84` | Amplitude modulation breathes without overdriving the bus. |
| Pre-Filter Pad | `preFilterPad` & `filterQ` | `0.65` gain, `Q <= 2.6` | Prevents resonant low-pass spikes from clipping. |
| Start / Stop Envelope | `synthFadeGain` | `40 ms` fade-in, `65 ms` detached stop fade | Eliminates start/stop pops without race conditions on rapid restart. |
| Volume Smoothing | `monitorGain.gain.setTargetAtTime` | `50 ms` time constant | Eliminates zipper noise when dragging the volume slider. |
| Master Safety | `safetyPadGain` → `masterLimiter` → `softClipper` | `0.82`, `ratio 10`, `2×` oversampled `tanh` (`0.94` ceiling) | Protects both `SYNTH` and loaded `FILE` playback from digital hard-clipping. |

---

## 3. Probe Modes (`DELIBERATE` vs `SLEEP`)

Defined in `shared/waveProbeContract.ts` (`WAVE_PROBE_MODES`) and enforced authoritatively in `server.ts`:

| Parameter | Deliberate Focus (`DELIBERATE`) | Overnight Sleep (`SLEEP`) |
| :--- | :--- | :--- |
| Intended Use | Conscious, eyes-closed binaural focus | All-night continuous gentle listening |
| Allowed Wave Rounds | All 6 presets (δ through γ + Pentad) | Strictly `DELTA_THETA_GROUND` and `THETA_ALPHA_BRIDGE` |
| Round Duration | `12 s` (`1.0×`) | `42 s` (`3.5×`) |
| Phase Drift / Tick | `0.14 rad` | `0.04 rad` |
| Waveform | Preset waveform (`sine`, `triangle`, `sawtooth`) | Forced pure `sine` |
| Carrier Ceiling | `520 Hz` | `186 Hz` |
| Binaural Split Scale | `1.0×` | `0.72×` |
| LPF Cutoff Scale / Cap | `1.0×` / `3200 Hz` | `0.48×` / `440 Hz` |
| Filter Q Scale | `1.0×` | `0.55×` |
| Sub Anchor / Shimmer | `1.0×` / `1.0×` | `1.18×` / `0.35×` |
| Isochronic Pulse Scale | `1.0×` | `0.25×` |
| Stereo Width / Pan Rate | `1.0×` / `1.0×` | `0.62×` / `0.35×` |
| Extra Attenuation | `0 dB` | `-5.5 dB` |
| Synth Glide Constant | `0.14 s` base (`0.28..1.45 s` scaled) | `0.45 s` base (`0.28..1.45 s` scaled) |

Attempted selection of higher-frequency rounds while in `SLEEP` mode is rejected server-side with `HTTP 400`.

### Softened High/Low Transition Timing

To keep switches between bright high-frequency rounds and warm low-frequency rounds smooth and click-free:
- **Server convergence (`advanceFrequencyConvergence`)**: `alpha = 0.05..0.24` (`SLEEP`) / `0.07..0.32` (`DELIBERATE`).
- **Round transition morph (`transitionMorphPct`)**: Quintic smootherstep S-curve over a `26%` entry/exit edge window (`0.78` entry floor, `0.80` exit floor; zero slope kink).
- **Split Web Audio `setTargetAtTime` constants**:
  - Carrier/sub/beat pitch (`freqTc`): `0.28..1.45 s`
  - Warmth filter cutoff & Q (`filterTc`): asymmetric — slower rising into bright highs (`1.6× freqTc`), smoother settling into warm lows (`1.35× freqTc`)
  - Upper harmonic shimmer & pan rate (`shimmerTc`): `1.55× freqTc`
  - 360° HRTF panner orbit (`panTc`): `0.42..1.85 s` (`1.85× freqTc`)
  - Round swell (`transitionGain`): `>= 0.55 s` (`2.2× freqTc`)
  - Waveform crossfade swap: `65 ms` dip to `0.24`, `95 ms` swap, `110 ms` bloom to `1.0`

### 360° HRTF Orbital Field

`computeSpatialOrbitPositions()` in `shared/waveProbeContract.ts` serves as the single source of truth shared by `server.ts`, Web Audio `PannerNode`s (`panningModel: 'HRTF'` with safe `StereoPannerNode` fallback), the Audio tab SVG radar, the WebGL shaders, and the viewport lane overlay:
- **Antipodal L/R binaural pair**: Always exact `180°` opposites around head center.
- **Elevated shimmer halo**: Sweeps overhead at `2×` harmonic azimuth.
- **Sub anchor**: Gently counter-orbits close to center.
- **Mode safety**: `SPEAKER_ISOCRON` forces `spread360Pct = 0` (dead-front mono, preventing comb filtering); `SLEEP` caps `spread360Pct <= 72%` and `|elevationDeg| <= 14°`.

---

## 4. Listening Profiles

User-selectable acoustic profiles (`WAVE_LISTENING_PROFILES`) adapt the same backend round for different transducers without unlocking raw DSP controls:

| Profile ID | Label | Binaural Factor | Stereo Width | Filter Scale | Pulse Scale | Sub / Shimmer |
| :--- | :--- | :---: | :---: | :---: | :---: | :---: |
| `CRYSTAL_AUTONOMOUS` | Crystal Auto | `0.85` | `0.72` | `1.00` | `0.72` | `1.00 / 1.00` |
| `HEADPHONE_BINAURAL` | Headphones | `1.00` | `0.92` | `1.08` | `0.45` | `0.90 / 1.15` |
| `SPEAKER_ISOCRON` | Speakers | `0.00` (mono-safe) | `0.12` | `0.95` | `1.15` | `1.20 / 0.85` |
| `SOFT_AMBIENT` | Soft Ambient | `0.60` | `0.65` | `0.68` | `0.35` | `1.15 / 0.75` |

---

## 5. Background Execution & Power Optimization

1. **Web Audio rendering**: Received SSE updates schedule `AudioParam.setTargetAtTime(...)` on the Web Audio graph. Delivery and local timers may be throttled or stopped in the background.
2. **Visibility-Aware `rAF` Suspension**: `useAudioTelemetry` pauses the 60 FPS `AnalyserNode` sampling loop and canvas oscilloscope whenever `document.hidden === true`, freeing CPU/GPU overnight and resuming instantaneously on return.
3. **Coalesced Background React Updates**: While hidden, incoming 250 ms SSE snapshots update `latestProbeSnapRef` and the audio engine directly without triggering React tree reconciliation. On `visibilitychange`, `focus`, or `pageshow`, React state flushes to the latest snapshot in one update.
4. **Automatic Context Recovery**: Both `ctx.onstatechange` and `visibilitychange` / `focus` / `pageshow` invoke `ensureRunning()`, recovering automatically from `'suspended'` or mobile iOS/Android `'interrupted'` states whenever a source is active.
5. **OS Media Session Integration**: Active `SYNTH` and `FILE` sessions publish `MediaMetadata` and register available handlers. This does not guarantee screen-off playback or audio focus.
6. **Resilient SSE Reconnection**: `EventSource` cleans up stale timers before reconnecting, auto-retries after `2500 ms` on drop, and reconnects immediately on browser `online` or tab refocus events.
7. **Race-Free Click-Free Teardown**: `stop()` detaches active synth references synchronously, ramps `synthFadeGain` to `0` over `~14 ms`, and disposes the detached node references after `65 ms`—preventing both audible stop clicks and collisions if the user restarts immediately.

---

## 6. Strict Backend Lock & API Contract

Raw frequency, waveform, harmonic mix, beat LFO, filter cutoff/Q, and binaural split are strictly **read-only** on the client. Users may only:
- Select a probe mode (`DELIBERATE` / `SLEEP`)
- Select a listening profile (`CRYSTAL_AUTONOMOUS` / `HEADPHONE_BINAURAL` / `SPEAKER_ISOCRON` / `SOFT_AMBIENT`)
- Select or advance allowed wave rounds, toggle `running`, or toggle `autonomousSync`
- Apply bounded micro-trim (`[-8, +8] Hz`) and monitor mute/gain (`0..0.45`)

### Endpoints

| Method | Path | Purpose |
| :--- | :--- | :--- |
| `GET` | `/api/wave-probe/health` | Lightweight daemon status (`running`, `autonomousSync`, `probeMode`, `listeningProfile`, `carrierHz`, `beatHz`, `filterCutoffHz`, `perceptualTrimDb`, `crystallizationPct`, `digestSha256`, `connectedClients`). |
| `GET` | `/api/wave-probe/state` | Full current `WaveProbeSnapshot` (`Cache-Control: no-store`). |
| `GET` | `/api/wave-probe/stream` | Server-Sent Events (`event: wave_round`) emitted every `250 ms` plus `: keepalive` every `15 s`. |
| `POST` | `/api/wave-probe/cycle` | Validated actions: `advance`, `select` (`roundId`), `set_mode` (`probeMode`), `set_listening_profile` (`listeningProfile`), `set_personalization` (`personalization`), `toggle_autonomous`, `toggle_running`, `bind_lease`, `revoke_lease`. Returns `HTTP 400` on invalid actions/IDs or blocked rounds in `SLEEP` mode. |

History entries are deduplicated server-side when the latest entry shares the same `cycleIndex`, `roundIndex`, and `digestSha256`, and React list keys include `timestampIso` and index to prevent duplicate-key warnings.

### Probe Personalization Sliders (`localStorage`: `sy4-probe-personalization-v1`)

| Field | Range | Default | Effect |
| :--- | :---: | :---: | :--- |
| `spatialSpreadPct` | `0..100%` | `68%` | All-round HRTF depth & antipodal L/R separation |
| `orbitSpeedPct` | `0..100%` | `36%` | Orbital rotation pace of the binaural dome & halo |
| `complexityPct` | `0..100%` | `35%` | Harmonics, shimmer, filter Q, stereo width & ripple |
| `goalDiversionPct` | `0..100%` | `0%` | Bounded departure from active round (mode-clamped) |
| `diversionBiasPct` | `-100..+100%` | `0%` | Steers diversion calmer (`δ/θ`) or brighter (`β/γ`) |
| `adaptationRatePct` | `0..100%` | `50%` | Controls glide & convergence speed |

### Audio-Visual Lane Sync (`src/services/audioVisualSync.ts`)

A zero-allocation 60 FPS `AudioVisualDrive` bridge (`localStorage`: `sy4-av-sync-v1`) converts live FFT bands and backend 360° orbit state into smoothed optical modulation without React re-renders:
- **Progressive band feathering**: Grounded lows (`attack 0.12 s / release 0.34 s`) up to silky highs (`attack 0.23 s / release 0.52 s`), with softer gain damping in `SLEEP` mode (`0.58×`).
- **Connected visual lanes**: All 4 WebGL raymarch shaders (`u_audio_*`, `u_orbit_left/right`, `u_transition_morph`), `GlslViewport` 2D orbital lane + 7-band micro-arc + Screen Filter Ant overlays, `SubThresholdLatticeCanvas` (moiré + antipodal onset shockwaves), and DOM-ref meters in `AudioControlBar` / `AudioTelemetryPanel`.
- **User controls**: `AV Sync` master toggle, `Sync Reaction Depth` (`0..100%`), `Orbit Cam`, `Onset Pulse`, and `Lane Arc`.

---

## 7. Key Files & Diagnostics

| File | Responsibility |
| :--- | :--- |
| `shared/waveProbeContract.ts` | Erased-type contract, bounds clamping, personalization sanitizer, and shared `computeSpatialOrbitPositions()` math. |
| `shared/probeLeaseDsp.ts` | Fail-closed `DeviceLease`, sample-indexed `WindowCursor`, per-mode band-limited pink calibration (`1–40 Hz` Deliberate / `0.5–8 Hz` Sleep), monotonic `seq` quarantine, and `convergeValue()`. |
| `server.ts` | Express async Wave-Round Probe daemon, mode/profile/personalization enforcement, quintic transition morph, `bootId` continuity, CORS support (`PROBE_CORS_ORIGINS`), and SSE stream. |
| `src/services/audioTelemetryService.ts` | Stereo 360° HRTF Web Audio engine, asymmetric glides, `transitionGain`, safety chain, auto-recovery, click-free fade stop, FFT/telemetry sampler, CSV/JSON export, and `getDiagnostics()`. |
| `src/services/audioVisualSync.ts` | Zero-allocation 60 FPS Audio-Visual Lane Sync bridge (`AudioVisualDrive`) with progressive band feathering, onset detector, and orbit pole projection. |
| `src/hooks/useAudioTelemetry.ts` | Single app-root controller bridging SSE, lease quarantine, background coalescing, `MediaSession`, personalization sync, and 60 FPS frame / visual-drive subscribers. |
| `src/components/AudioControlBar.tsx` | Persistent top audio strip with source toggles, `Deliberate / Sleep` quick toggle, **AV Sync** live-pulse toggle, mute/volume, GPU RMS meter, and probe readout. |
| `src/components/AudioTelemetryPanel.tsx` | Dedicated **Audio** tab with mode selector, crystallization meter, listening profiles, wave-round grid, live 360° orbital SVG radar, **Visual Lane Sync** card, 6 personalization sliders, oscilloscope/FFT canvas, locked readouts, and history. |
| `scripts/test_probe_lease_dsp.mjs` | 16 automated checks (`npm run test:probe`) covering leases, calibration, bounds, convergence, 360° orbit symmetry, personalization, and AV-sync drive. |

### Diagnostics Snapshot (`engine.getDiagnostics()`)

Returns `{ contextState, sampleRate, fftSize, baseLatencyMs, outputLatencyMs, mode }` for runtime verification without adding noisy log panels to the UI.

### Practical Notes for All-Night Mobile Use

- Keep the tab open (screen may be locked or off) and use **Overnight Sleep** mode with **Headphones** or **Speakers** profile as appropriate.
- Assist tab Text-to-Speech (`window.speechSynthesis`) is intentionally decoupled from the audio telemetry engine and **AudioControlBar**.
- Microphone input (`MIC`) is always auto-muted at the monitor output to prevent feedback loops.
