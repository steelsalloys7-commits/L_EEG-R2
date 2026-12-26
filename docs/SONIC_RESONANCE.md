# Sonic Resonance (audio overhaul)

Status: draft for review. Not compiled or run by the author; see Test plan.

## Scope

Makes the EEG spectrum audible. Each of the 7 `atlasOdmState.fftBands` (SUB, BASS, L-MID, MID, U-MID, PRES, BRIL) drives one voice. Voices are coupled (Kuramoto-style) and react to coherence, perturbation, drift, cognitive load and lattice rotation.

`src/hooks/useAxiomEngine.ts` is NOT modified. The audio hook only reads `AxiomState`.

## Files

| File | Change | Purpose |
|---|---|---|
| `src/services/sonicResonanceEngine.ts` | new | Web Audio engine: 7 voices, 3 modes, limiter, read-only analyser probe |
| `src/hooks/useSonicResonance.ts` | new | 66 ms loop mapping AxiomState to engine input; enable/level state |
| `src/components/SonicPanel.tsx` | new | Start/stop, level, mode buttons, EEG-in vs audio-out bars |
| `src/App.tsx` | modified | 2 imports, 1 hook call, panel rendered in TUNNEL tab |
| `docs/SONIC_RESONANCE.md` | new | This document |

## App.tsx changes (exact)

1. Import added between the PresetExportModal and SpectTab imports: `import { SonicPanel } from './components/SonicPanel';`
2. Import added after the useAxiomEngine import: `import { useSonicResonance } from './hooks/useSonicResonance';`
3. After `const { state, vault } = engine;` added: `const sonic = useSonicResonance(state);`
4. The `state.activeTab === 'TUNNEL'` block now renders a fragment containing `<div className="p-3 pb-0"><SonicPanel .../></div>` followed by the unchanged `<TunnelTab .../>`. TunnelTab's props are unchanged; its lines are re-indented by two spaces only.

No other lines changed. App.tsx was edited by hand through the GitHub API, so review the PR diff for whitespace or transcription differences.

## Signal map

| Source (AxiomState) | Effect |
|---|---|
| `atlasOdmState.fftBands[i].value` | Loudness of voice i |
| `atlasOdmState.sonicSwapMode` | Timbre mode (below) |
| `dominantFrequencyHz` | Fundamental in chroma_cascade (x6, clamped 55..220 Hz) |
| `phaseCoherencePct` | Coupling strength K = 0.4 + 2.2 * coherence |
| `perturbation`, `effectiveUnicriticDrift` | Vibrato depth/rate, gain reduction |
| `cognitiveLoadPct` | Extra vibrato depth |
| `rotationPhaseRad` | Stereo motion (chroma_cascade, quantum_resonance) |
| `odmGateOn` AND `checkPassTrueOnly` AND NOT `paused` | Audio gate (master gain 0 when false) |
| `asAtlasRedActive` | Master x0.45 and alternating semitone detune |

## Modes

- `prismatic_swap`: sine bank at 55,110,220,440,880,1760,3520 Hz, spread across the stereo field.
- `chroma_cascade`: triangle harmonics 1,2,3,4,5,6,8 of the fundamental, phase-lagged pan.
- `quantum_resonance`: shared noise through 7 band-pass resonators; Q falls from 60 toward 4 as instability rises.

## Safety and constraints

- Master level clamped 0.01..0.20 (default 0.10); DynamicsCompressor limiter on output.
- Audio starts only from a click (toggle). No autoplay. No network access.
- DOM-03 'probe only without mutation': `probe()` is display-only and is never written back into EEG/FFT state.
- Loop pauses while `document.hidden`; engine resumes on `visibilitychange`.

## Persistence

Survives HUD tab switches, HUD hide and preset application (hook lives in App). Not persisted across reload: enabled flag, level. Mode lives in atlasOdmState (initial `prismatic_swap`).

## Known limitations

- SonicPanel writes `sonicSwapMode` and `sonicSwapCount` directly via updateField; it spreads the render-time atlas object, so a concurrent tick update to fftBands can be overwritten for one tick. Alternative: pass `engine.cycleSonicSwapMode`.
- The full body of `reanchorAtlasAndRestore` was not reviewed; its visible part spreads atlasOdmState and re-opens the ODM gate (audio unmutes).
- GLSL shaders do not yet consume the audio probe.
- Not built or run by the author. tsconfig strictness not checked.

## Test plan

1. `npm run build` passes.
2. TUNNEL tab: Start Audio; each mode audible; toast text matches state.
3. Switch modes while playing: no clicks.
4. Toggle ODM gate off: audio mutes; on: returns.
5. Trigger atlasLostPath: level drops and detunes; re-anchor clears it.
6. Switch HUD tabs, hide HUD, apply a preset: audio continues.
7. Hide browser tab, return: audio resumes.
