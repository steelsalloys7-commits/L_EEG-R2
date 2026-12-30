# Audio Engine & Backend Wave-Round Probe Architecture

This document describes the live offline-capable Web Audio stereo listening engine, the authoritative Express backend Wave-Round Probe daemon, anti-crackle headroom staging, and the optimizations that keep playback smooth in background tabs and overnight sleep sessions.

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
oscLeft  (leftHz + trim)       --> leftGain (0.24)  --> leftPanner (-width)  --+
oscRight (rightHz + trim)      --> rightGain (0.24) --> rightPanner (+width) --+
oscSub   (sine, carrier/2)     --> subGain (<=0.22) ---------------------------+--> pulseGain (base 0.35..0.84)
oscHarm  (sine, 1.5*c+0.25*b)  --> harmGain (<=0.18) --> shimmerPanner (LFO) --+      ^
                                                                 ^                    |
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
                                                                             synthLimiter (thr -14, ratio 8)
                                                                                      |
                                                                                      v
                                                                             synthFadeGain (0 -> 1 fade-in, 1 -> 0 stop)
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
| Synth Glide Constant | `0.14 s` | `0.45 s` |

Attempted selection of higher-frequency rounds while in `SLEEP` mode is rejected server-side with `HTTP 400`.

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

1. **Decoupled Native Audio Thread**: Every SSE wave-round tick immediately schedules `AudioParam.setTargetAtTime(...)` straight onto the native Web Audio graph (`synthGlideSec`), even when the tab or screen is hidden.
2. **Visibility-Aware `rAF` Suspension**: `useAudioTelemetry` pauses the 60 FPS `AnalyserNode` sampling loop and canvas oscilloscope whenever `document.hidden === true`, freeing CPU/GPU overnight and resuming instantaneously on return.
3. **Coalesced Background React Updates**: While hidden, incoming 250 ms SSE snapshots update `latestProbeSnapRef` and the audio engine directly without triggering React tree reconciliation. On `visibilitychange`, `focus`, or `pageshow`, React state flushes to the latest snapshot in one update.
4. **Automatic Context Recovery**: Both `ctx.onstatechange` and `visibilitychange` / `focus` / `pageshow` invoke `ensureRunning()`, recovering automatically from `'suspended'` or mobile iOS/Android `'interrupted'` states whenever a source is active.
5. **OS Media Session Integration**: Active `SYNTH` and `FILE` sessions publish `MediaMetadata` and wire `play`, `pause`, `stop`, and `nexttrack` (next wave round) handlers on `navigator.mediaSession`. This keeps mobile/desktop OS audio sessions prioritized during screen-off playback and enables headset / lock-screen control.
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
| `POST` | `/api/wave-probe/cycle` | Validated actions: `advance`, `select` (`roundId`), `set_mode` (`probeMode`), `set_listening_profile` (`listeningProfile`), `toggle_autonomous`, `toggle_running`. Returns `HTTP 400` on invalid actions/IDs or blocked rounds in `SLEEP` mode. |

History entries are deduplicated server-side when the latest entry shares the same `cycleIndex`, `roundIndex`, and `digestSha256`, and React list keys include `timestampIso` and index to prevent duplicate-key warnings.

---

## 7. Key Files & Diagnostics

| File | Responsibility |
| :--- | :--- |
| `shared/waveProbeContract.ts` | Erased-type contract shared by Node 22 (`server.ts`) and Vite (`src/`). |
| `server.ts` | Express async Wave-Round Probe daemon, mode/profile enforcement, SSE stream, and API routes. |
| `src/services/audioTelemetryService.ts` | Stereo Web Audio engine, safety chain, auto-recovery, click-free fade stop, FFT/telemetry sampler, CSV/JSON export, and `getDiagnostics()`. |
| `src/hooks/useAudioTelemetry.ts` | Single app-root controller bridging SSE, background coalescing, `MediaSession`, and 60 FPS frame subscribers. |
| `src/components/AudioControlBar.tsx` | Persistent top audio strip with source toggles, `Deliberate / Sleep` quick toggle, mute/volume, live RMS meter, and probe readout. |
| `src/components/AudioTelemetryPanel.tsx` | Dedicated **Audio** tab with mode selector, crystallization meter, listening profiles, wave-round grid, oscilloscope/FFT canvas, locked parameter readouts, and history. |

### Diagnostics Snapshot (`engine.getDiagnostics()`)

Returns `{ contextState, sampleRate, fftSize, baseLatencyMs, outputLatencyMs, mode }` for runtime verification without adding noisy log panels to the UI.

### Practical Notes for All-Night Mobile Use

- Keep the tab open (screen may be locked or off) and use **Overnight Sleep** mode with **Headphones** or **Speakers** profile as appropriate.
- Assist tab Text-to-Speech (`window.speechSynthesis`) is intentionally decoupled from the audio telemetry engine and **AudioControlBar**.
- Microphone input (`MIC`) is always auto-muted at the monitor output to prevent feedback loops.
